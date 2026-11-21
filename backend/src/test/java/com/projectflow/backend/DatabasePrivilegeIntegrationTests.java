package com.projectflow.backend;

import java.security.SecureRandom;
import java.sql.*;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;
import com.projectflow.backend.team.*;
import com.projectflow.backend.team.outbox.*;
import com.projectflow.backend.organization.OrganizationService;
import com.projectflow.backend.project.*;
import com.projectflow.backend.task.*;
import com.projectflow.backend.user.UserService;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Privilege proof only for this disposable fixture. Never accepts external DB/role overrides. */
@SpringBootTest(properties={"logging.level.root=WARN","debug=false","spring.devtools.add-properties=false",
    "spring.flyway.enabled=false","app.invitations.mode=webhook","app.invitations.site-url=https://app.example.test",
    "app.invitations.webhook-url=https://provider.example.test/mail","app.invitations.webhook-secret=ephemeral-fixture-only",
    "app.invitations.profile-id=local-v1","app.invitations.outbox.worker-enabled=false",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"})
@AutoConfigureMockMvc
class DatabasePrivilegeIntegrationTests {
    private static PostgreSQLContainer database;
    private static final String RUNTIME="pf_runtime", MIGRATION="pf_migration";
    private static final String RUNTIME_PASSWORD=UUID.randomUUID().toString(), MIGRATION_PASSWORD=UUID.randomUUID().toString();
    private static final byte[] KEY=new byte[32];
    static {new SecureRandom().nextBytes(KEY);}
    private static final String KEY_ID=InvitationOutboxConfiguration.fingerprint(KEY);

    @DynamicPropertySource static void isolatedDatabase(DynamicPropertyRegistry properties) throws Exception {
        database=new PostgreSQLContainer("postgres:17-alpine"); database.start();
        try(var connection=admin();var sql=connection.createStatement()) {
            // All role/ACL changes below affect only a newly created, disposable container.
            sql.execute("CREATE ROLE "+RUNTIME+" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+RUNTIME_PASSWORD+"'");
            sql.execute("CREATE ROLE "+MIGRATION+" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+MIGRATION_PASSWORD+"'");
            sql.execute("CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS");
            sql.execute("CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS");
            sql.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
            sql.execute("REVOKE CREATE,TEMPORARY ON DATABASE "+database.getDatabaseName()+" FROM PUBLIC");
            sql.execute("CREATE SCHEMA auth");
            sql.execute("REVOKE ALL ON SCHEMA auth FROM PUBLIC,anon,authenticated");
            sql.execute("CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ,encrypted_password TEXT,raw_user_meta_data JSONB)");
            sql.execute("CREATE SCHEMA projectflow AUTHORIZATION "+MIGRATION);
            sql.execute("REVOKE ALL ON SCHEMA projectflow FROM PUBLIC,anon,authenticated");
            sql.execute("GRANT USAGE ON SCHEMA auth TO "+MIGRATION+","+RUNTIME);
            sql.execute("GRANT REFERENCES(id) ON auth.users TO "+MIGRATION);
            sql.execute("GRANT SELECT(id,email,email_confirmed_at) ON auth.users TO "+RUNTIME);
            sql.execute("ALTER DEFAULT PRIVILEGES FOR ROLE "+MIGRATION+" IN SCHEMA projectflow REVOKE ALL ON TABLES FROM PUBLIC,anon,authenticated");
            // Global default revoke is needed: per-schema revokes cannot undo global PUBLIC EXECUTE.
            sql.execute("ALTER DEFAULT PRIVILEGES FOR ROLE "+MIGRATION+" REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC");
        }
        Flyway.configure().dataSource(database.getJdbcUrl(),MIGRATION,MIGRATION_PASSWORD)
            .schemas("projectflow").defaultSchema("projectflow").createSchemas(false).load().migrate();
        try(var connection=admin();var sql=connection.createStatement()) {
            sql.execute("GRANT USAGE ON SCHEMA projectflow TO "+RUNTIME);
            sql.execute("GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA projectflow TO "+RUNTIME);
            sql.execute("REVOKE ALL ON projectflow.flyway_schema_history FROM "+RUNTIME);
        }
        try(var connection=migrator();var sql=connection.createStatement()) {
            // No application functions exist in V1-V7; test a future-function default privilege canary.
            sql.execute("CREATE FUNCTION projectflow.privilege_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'");
        }
        properties.add("spring.datasource.url",database::getJdbcUrl);
        properties.add("spring.datasource.username",()->RUNTIME);
        properties.add("spring.datasource.password",()->RUNTIME_PASSWORD);
        properties.add("app.invitations.outbox.active-key-id",()->KEY_ID);
        properties.add("app.invitations.outbox.keys-json",()->"{\""+KEY_ID+"\":\""+Base64.getEncoder().encodeToString(KEY)+"\"}");
    }
    static Connection admin() throws SQLException {return DriverManager.getConnection(database.getJdbcUrl(),database.getUsername(),database.getPassword());}
    static Connection migrator() throws SQLException {return DriverManager.getConnection(database.getJdbcUrl(),MIGRATION,MIGRATION_PASSWORD);}
    static Connection runtime() throws SQLException {return DriverManager.getConnection(database.getJdbcUrl(),RUNTIME,RUNTIME_PASSWORD);}
    @AfterAll static void destroy() {if(database!=null)database.stop();}
    @Autowired JdbcTemplate jdbc;
    @Autowired UserService users;
    @Autowired OrganizationService organizations;
    @Autowired ProjectService projects;
    @Autowired TaskService tasks;
    @Autowired TeamService team;
    @Autowired InvitationOutbox outbox;
    @Autowired InvitationOutboxWorker worker;
    @Autowired InvitationTokenCipher cipher;
    @Autowired MockMvc mvc;
    @MockitoBean InvitationWebhookTransport transport;
    UUID owner,invitee,outsider,org,otherOrg;
    @BeforeEach void fixtures() throws Exception {
        try(var connection=admin();var sql=connection.createStatement()) {sql.execute("TRUNCATE projectflow.organizations,projectflow.app_users,auth.users CASCADE");}
        owner=user("owner@example.test");invitee=user("invitee@example.test");outsider=user("outsider@example.test");
        org=organizations.create(owner,"Restricted team","restricted").id();
        otherOrg=organizations.create(outsider,"Other team","other").id();
        when(transport.send(any(),any(),any(),any())).thenReturn(DeliveryOutcome.accepted());
    }
    UUID user(String email) throws Exception {
        UUID id=UUID.randomUUID();
        try(var connection=admin();var sql=connection.prepareStatement("INSERT INTO auth.users VALUES (?,?,now(),'not-readable','{}')")) {
            sql.setObject(1,id);sql.setString(2,email);sql.executeUpdate();
        }
        // Profile provisioning and FK checks run with the actual restricted application datasource.
        users.provision(id,email);return id;
    }
    static void denied(Connection connection,String statement) {
        var failure=assertThrows(SQLException.class,()->{try(var sql=connection.createStatement()){sql.execute(statement);}});
        assertEquals("42501",failure.getSQLState(),"Expected insufficient_privilege: "+statement);
    }
    static long number(Connection connection,String statement) throws SQLException {
        try(var sql=connection.createStatement();var result=sql.executeQuery(statement)){assertTrue(result.next());return result.getLong(1);}
    }
    @Test void runtimeHasDmlButNoOwnershipElevationOrDdl() throws Exception {
        assertEquals(RUNTIME,jdbc.queryForObject("SELECT current_user",String.class));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)",Integer.class));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)",Integer.class));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='projectflow' AND pg_get_userbyid(c.relowner)=current_user",Integer.class));
        assertFalse(jdbc.queryForObject("SELECT has_schema_privilege(current_user,'projectflow','CREATE')",Boolean.class));
        try(var connection=runtime()) {
            for(String sql:List.of("CREATE TABLE projectflow.forbidden(id int)","ALTER TABLE projectflow.app_users ADD COLUMN forbidden int",
                    "DROP TABLE projectflow.app_users CASCADE","TRUNCATE projectflow.app_users CASCADE","CREATE SCHEMA forbidden",
                    "CREATE TEMP TABLE forbidden(id int)","CREATE ROLE forbidden","SET ROLE pf_migration","ALTER ROLE pf_runtime SUPERUSER")) denied(connection,sql);
        }
        assertEquals(7,jdbc.queryForObject("SELECT count(*) FROM information_schema.tables WHERE table_schema='projectflow' AND table_name IN ('organizations','projects','tasks','organization_invitations','invitation_delivery_outbox','invitation_outbox_nonces','app_users')",Integer.class));
    }
    @Test void migrationOwnerAppliedV1ThroughV10WithoutSuperuserAndRuntimeCannotMigrate() throws Exception {
        try(var connection=migrator()) {
            assertEquals(10,number(connection,"SELECT count(*) FROM projectflow.flyway_schema_history WHERE success AND version IS NOT NULL"));
            assertEquals(0,number(connection,"SELECT count(*) FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls)"));
            try(var sql=connection.createStatement()) {
                sql.execute("CREATE TABLE projectflow.migration_probe(id int)");sql.execute("ALTER TABLE projectflow.migration_probe ADD COLUMN extra int");sql.execute("DROP TABLE projectflow.migration_probe");
            }
            denied(connection,"SELECT encrypted_password FROM auth.users");
        }
        assertThrows(org.flywaydb.core.api.FlywayException.class,()->Flyway.configure().dataSource(database.getJdbcUrl(),RUNTIME,RUNTIME_PASSWORD)
            .schemas("projectflow").defaultSchema("projectflow").createSchemas(false).load().migrate());
    }
    @Test void everyApplicationTableHasOnlyRequiredRuntimeDmlAndNoBrowserRights() throws Exception {
        try(var connection=admin();var sql=connection.createStatement();var rows=sql.executeQuery("SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='projectflow' AND c.relkind IN ('r','p')")) {
            while(rows.next()) {
                long oid=rows.getLong(1);String table=rows.getString(2);
                for(String role:List.of("anon","authenticated")) {
                    assertEquals(0,number(connection,"SELECT count(*) FROM (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) v(p) WHERE has_table_privilege('"+role+"',"+oid+",p)"));
                    assertEquals(0,number(connection,"SELECT count(*) FROM pg_attribute WHERE attrelid="+oid+" AND attnum>0 AND NOT attisdropped AND has_column_privilege('"+role+"',"+oid+",attnum,'SELECT,INSERT,UPDATE,REFERENCES')"));
                }
                if(!table.equals("flyway_schema_history")) {
                    for(String permission:List.of("SELECT","INSERT","UPDATE","DELETE")) assertEquals(1,number(connection,"SELECT has_table_privilege('pf_runtime',"+oid+",'"+permission+"')::int"));
                    for(String permission:List.of("TRUNCATE","REFERENCES","TRIGGER","SELECT WITH GRANT OPTION")) assertEquals(0,number(connection,"SELECT has_table_privilege('pf_runtime',"+oid+",'"+permission+"')::int"));
                }
            }
        }
    }
    @Test void browserSchemaAndFunctionAccessAreDeniedIncludingFutureDefaults() throws Exception {
        for(String role:List.of("anon","authenticated")) try(var connection=admin();var sql=connection.createStatement()) {
            assertEquals(0,number(connection,"SELECT has_schema_privilege('"+role+"','projectflow','USAGE,CREATE')::int"));
            assertEquals(0,number(connection,"SELECT has_function_privilege('"+role+"','projectflow.privilege_probe()','EXECUTE')::int"));
            sql.execute("SET ROLE "+role);
            denied(connection,"SELECT * FROM projectflow.invitation_delivery_outbox");denied(connection,"SELECT * FROM projectflow.invitation_outbox_nonces");
            denied(connection,"SELECT projectflow.privilege_probe()");denied(connection,"SELECT id FROM auth.users");
        }
    }
    @Test void authReadsAreLimitedToExactlyThreeColumnsAndCannotWrite() throws Exception {
        assertEquals("owner@example.test",jdbc.queryForObject("SELECT email FROM auth.users WHERE id=? AND email_confirmed_at IS NOT NULL",String.class,owner));
        assertFalse(jdbc.queryForObject("SELECT has_table_privilege(current_user,'auth.users','SELECT')",Boolean.class));
        try(var connection=runtime()) {
            denied(connection,"SELECT * FROM auth.users");denied(connection,"SELECT encrypted_password FROM auth.users");denied(connection,"SELECT raw_user_meta_data FROM auth.users");
            denied(connection,"UPDATE auth.users SET email='forbidden@example.test'");denied(connection,"DELETE FROM auth.users");
            denied(connection,"INSERT INTO auth.users(id) VALUES(gen_random_uuid())");
        }
    }
    @Test void projectTaskAuditAndTenantChecksOperateUnderRestrictedCredentials() throws Exception {
        var project=projects.create(org,owner,new CreateProjectRequest("Restricted project",null,ProjectStatus.PLANNED));
        var task=tasks.create(org,project.id(),owner,TaskRequest.fromJson(Map.of("title","Restricted task")));
        assertEquals(task.id(),tasks.get(org,project.id(),task.id(),owner).id());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity WHERE task_id=?",Integer.class,task.id()));
        mvc.perform(get("/api/v1/organizations/"+org+"/projects/"+project.id()).with(jwt().jwt(j->j.subject(outsider.toString())))).andExpect(status().isNotFound());
        mvc.perform(post("/api/v1/organizations/"+org+"/invitations").with(jwt().jwt(j->j.subject(outsider.toString()))).contentType("application/json")
            .content("{\"email\":\"new@example.test\",\"role\":\"MEMBER\"}")).andExpect(status().isNotFound());
    }
    @Test void outboxClaimsRetriesRecoveryAndErasureOperateWithoutDdlOrBroadAuth() {
        var created=team.invite(org,owner,"invitee@example.test","MEMBER");var claim=outbox.claim(1).getFirst();
        assertTrue(outbox.finish(claim,DeliveryOutcome.retry("TIMEOUT")));
        jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET next_attempt_at=clock_timestamp() WHERE id=?",claim.id());
        var retried=outbox.claim(1).getFirst();
        jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET updated_at=created_at,lease_until=clock_timestamp() WHERE id=?",retried.id());
        outbox.maintain();jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET next_attempt_at=clock_timestamp() WHERE id=?",claim.id());
        var recovered=outbox.claim(1).getFirst();assertFalse(outbox.finish(retried,DeliveryOutcome.accepted()));worker.deliver(recovered);
        assertEquals("SUCCEEDED",jdbc.queryForObject("SELECT state FROM projectflow.invitation_delivery_outbox WHERE invitation_id=?",String.class,created.invitation().id()));
        assertNull(jdbc.queryForObject("SELECT ciphertext FROM projectflow.invitation_delivery_outbox WHERE invitation_id=?",byte[].class,created.invitation().id()));
        verify(transport).send(any(),eq(claim.id()),eq("invitee@example.test"),any());
    }
    @Test void acceptanceAndRevocationUseNarrowAuthGrantsAndKeepTenantIsolation() throws Exception {
        var created=team.invite(org,owner,"invitee@example.test","MEMBER");var claim=outbox.claim(1).getFirst();String token;
        try(var payload=outbox.preflight(claim)){token=cipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext);}
        assertEquals(org,team.accept(token,invitee).organizationId());
        assertEquals("CANCELLED",jdbc.queryForObject("SELECT state FROM projectflow.invitation_delivery_outbox WHERE id=?",String.class,claim.id()));
        var second=team.invite(org,owner,"other@example.test","MEMBER");
        mvc.perform(delete("/api/v1/organizations/"+otherOrg+"/invitations/"+second.invitation().id()).with(jwt().jwt(j->j.subject(outsider.toString())))).andExpect(status().isNotFound());
        team.revoke(org,second.invitation().id(),owner);
        assertNull(jdbc.queryForObject("SELECT ciphertext FROM projectflow.invitation_delivery_outbox WHERE invitation_id=?",byte[].class,second.invitation().id()));
    }
}
