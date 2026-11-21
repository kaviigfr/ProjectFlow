package com.projectflow.backend;

import java.sql.*;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.*;
import org.testcontainers.postgresql.PostgreSQLContainer;
import static org.junit.jupiter.api.Assertions.*;

/** Always creates its own container/databases. No external datasource overrides. */
class ChatMigrationIntegrationTests {
    private static PostgreSQLContainer container;
    private record Database(String url) {
        Connection connect() throws SQLException {
            return DriverManager.getConnection(url, container.getUsername(), container.getPassword());
        }
        Flyway flyway(String target) {
            return Flyway.configure().dataSource(url, container.getUsername(), container.getPassword())
                    .locations("classpath:db/migration").schemas("projectflow").defaultSchema("projectflow")
                    .target(target).load();
        }
    }
    // These deliberately straddle Java's signed UUID ordering boundary.
    private static final UUID A = UUID.fromString("f0000000-0000-4000-8000-000000000001");
    private static final UUID B = UUID.fromString("10000000-0000-4000-8000-000000000002");
    private static final UUID C = UUID.fromString("20000000-0000-4000-8000-000000000003");
    private static final UUID ORG = UUID.fromString("30000000-0000-4000-8000-000000000004");

    @BeforeAll static void start() {
        container = new PostgreSQLContainer("postgres:17-alpine")
                .withDatabaseName("migration_fixture")
                .withPassword(UUID.randomUUID().toString());
        container.start();
        assertNotEquals(55432, container.getMappedPort(5432), "Never use the developer port");
    }
    @AfterAll static void stop() { if (container != null) container.stop(); }

    private Database database(String version) throws Exception {
        String name = "case_" + UUID.randomUUID().toString().replace("-", "");
        try (var c = DriverManager.getConnection(container.getJdbcUrl(), container.getUsername(), container.getPassword());
             var s = c.createStatement()) { s.execute("CREATE DATABASE " + name); }
        var db = new Database("jdbc:postgresql://" + container.getHost() + ":" + container.getMappedPort(5432) + "/" + name);
        execute(db, "CREATE SCHEMA auth; CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ)");
        db.flyway(version).migrate();
        db.flyway(version).validate();
        return db;
    }
    private static void execute(Database db, String sql, Object... args) throws Exception {
        try (var c = db.connect(); var s = c.prepareStatement(sql)) {
            for (int n = 0; n < args.length; n++) s.setObject(n + 1, args[n]);
            s.execute();
        }
    }
    private static String scalar(Database db, String sql) throws Exception {
        try (var c = db.connect(); var s = c.createStatement(); var r = s.executeQuery(sql)) {
            assertTrue(r.next()); return r.getObject(1) instanceof Boolean value ? value.toString() : r.getString(1);
        }
    }
    private static void seed(Database db) throws Exception {
        for (UUID user : List.of(A, B, C)) {
            execute(db, "INSERT INTO auth.users VALUES (?, 'fixture@example.test', now())", user);
            execute(db, "INSERT INTO projectflow.app_users(id,full_name) VALUES (?, 'Migration fixture')", user);
        }
        execute(db, "INSERT INTO projectflow.organizations(id,name,slug,created_by) VALUES (?, 'Preserve workspace','preserve-workspace',?)", ORG, A);
        for (UUID user : List.of(A, B, C)) execute(db,
                "INSERT INTO projectflow.organization_memberships(organization_id,user_id,role) VALUES (?,?,'MEMBER')", ORG, user);
        execute(db, "INSERT INTO projectflow.projects(organization_id,name,created_by) VALUES (?, 'Preserve project',?)", ORG, A);
    }
    private static UUID direct(Database db, int participants) throws Exception {
        UUID id = UUID.randomUUID();
        execute(db, "INSERT INTO projectflow.chat_conversations(id,organization_id,kind,created_by) VALUES (?,?,'DIRECT',?)", id, ORG, A);
        for (UUID user : List.of(A, B, C).subList(0, participants)) execute(db,
                "INSERT INTO projectflow.chat_participants(organization_id,conversation_id,user_id) VALUES (?,?,?)", ORG, id, user);
        return id;
    }
    private static UUID message(Database db, UUID chat, UUID sender) throws Exception {
        UUID id = UUID.randomUUID();
        execute(db, "INSERT INTO projectflow.chat_messages(id,organization_id,conversation_id,sender_id,body) VALUES (?,?,?,?, 'Preserve this history')", id, ORG, chat, sender);
        return id;
    }
    private static List<String> snapshot(Database db, boolean chat) throws Exception {
        // Catalog definitions rather than OIDs; all non-chat table definitions must stay unchanged.
        String filter = chat ? "LIKE 'chat_%'" : "NOT LIKE 'chat_%' AND c.relname <> 'flyway_schema_history'";
        var result = new ArrayList<String>();
        try (var c = db.connect(); var s = c.createStatement(); var r = s.executeQuery("""
                SELECT 'column:'||c.relname||':'||a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull||':'||COALESCE(pg_get_expr(d.adbin,d.adrelid),'')
                FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
                LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
                WHERE n.nspname='projectflow' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND c.relname
                """ + filter + " UNION ALL SELECT 'constraint:'||c.relname||':'||k.conname||':'||pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='projectflow' AND c.relname " + filter
                + " UNION ALL SELECT 'index:'||c.relname||':'||pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='projectflow' AND c.relname " + filter + " ORDER BY 1")) {
            while (r.next()) result.add(r.getString(1));
        }
        return result;
    }
    private static List<String> existingData(Database db) throws Exception {
        var data = new ArrayList<String>();
        for (String table : List.of("app_users", "organizations", "organization_memberships", "projects")) {
            data.add(scalar(db, "SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id)::text,'[]') FROM projectflow." + table + " t"));
        }
        return data;
    }
    private static void assertApplied(Database db) throws Exception {
        assertEquals("-179899615", scalar(db, "SELECT checksum FROM projectflow.flyway_schema_history WHERE version='8' AND success"));
        assertEquals("-218219053", scalar(db, "SELECT checksum FROM projectflow.flyway_schema_history WHERE version='9' AND success"));
        assertEquals("9", scalar(db, "SELECT count(*) FROM projectflow.flyway_schema_history WHERE success AND version IS NOT NULL"));
        assertEquals("true", scalar(db, "SELECT pg_get_constraintdef(oid) LIKE '%FOREIGN KEY (sender_id) REFERENCES projectflow.app_users(id)%' FROM pg_constraint WHERE conrelid='projectflow.chat_messages'::regclass AND conname='fk_chat_message_sender'"));
        assertEquals("true", scalar(db, "SELECT indisvalid AND indisunique FROM pg_index WHERE indexrelid='projectflow.uq_chat_direct_pair'::regclass"));
        db.flyway("9").validate();
    }
    @Test void populatedV8UpgradePreservesHistoryRowsAndNonChatSchema() throws Exception {
        var db = database("8"); seed(db); UUID chat = direct(db, 2), msg = message(db, chat, B);
        var beforeSchema = snapshot(db, false); var beforeData = existingData(db);
        String oldHistory = scalar(db, "SELECT jsonb_agg(to_jsonb(h) ORDER BY installed_rank)::text FROM projectflow.flyway_schema_history h WHERE version IS NOT NULL");
        assertEquals(1, db.flyway("9").migrate().migrationsExecuted);
        assertApplied(db);
        assertEquals(beforeSchema, snapshot(db, false)); assertEquals(beforeData, existingData(db));
        assertEquals(oldHistory, scalar(db, "SELECT jsonb_agg(to_jsonb(h) ORDER BY installed_rank)::text FROM projectflow.flyway_schema_history h WHERE version::int<=8"));
        assertEquals(B + ":" + A, scalar(db, "SELECT direct_user_low::text||':'||direct_user_high::text FROM projectflow.chat_conversations WHERE id='" + chat + "'"));
        assertEquals("Preserve this history", scalar(db, "SELECT body FROM projectflow.chat_messages WHERE id='" + msg + "'"));
        // With the new sender FK, removing a participant must retain historical messages.
        execute(db, "DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?", ORG, B);
        assertEquals("1", scalar(db, "SELECT count(*) FROM projectflow.chat_messages WHERE id='" + msg + "'"));
        assertEquals("0", scalar(db, "SELECT count(*) FROM projectflow.chat_participants WHERE conversation_id='" + chat + "' AND user_id='" + B + "'"));
        // A fresh V1-V9 chain must have the same final chat definitions.
        var fresh = database("9"); assertApplied(fresh); assertEquals(snapshot(db, true), snapshot(fresh, true));
    }
    @Test void emptyV8UpgradeAndFreshPathBothValidate() throws Exception {
        var upgrade = database("8"); var before = snapshot(upgrade, false);
        assertEquals(1, upgrade.flyway("9").migrate().migrationsExecuted); assertApplied(upgrade);
        assertEquals(before, snapshot(upgrade, false));
        var fresh = database("9"); assertApplied(fresh); seed(fresh);
        assertEquals(snapshot(upgrade, true), snapshot(fresh, true));
        assertEquals("0", scalar(upgrade, "SELECT count(*) FROM projectflow.chat_conversations"));
        assertEquals(0, fresh.flyway("9").migrate().migrationsExecuted);
    }
    private static void assertRollback(Database db, List<String> before, String messageCount) throws Exception {
        assertEquals(before, snapshot(db, true));
        assertEquals("0", scalar(db, "SELECT count(*) FROM information_schema.columns WHERE table_schema='projectflow' AND table_name='chat_conversations' AND column_name LIKE 'direct_user_%'"));
        assertEquals("8", scalar(db, "SELECT count(*) FROM projectflow.flyway_schema_history WHERE success AND version IS NOT NULL"));
        assertEquals("0", scalar(db, "SELECT count(*) FROM projectflow.flyway_schema_history WHERE version='9'"));
        assertEquals(messageCount, scalar(db, "SELECT count(*) FROM projectflow.chat_messages"));
        assertEquals("-179899615", scalar(db, "SELECT checksum FROM projectflow.flyway_schema_history WHERE version='8'"));
    }
    @Test void ambiguousDirectParticipantCountsAbortAndRollback() throws Exception {
        for (int count : List.of(0, 1, 3)) {
            var db = database("8"); seed(db); direct(db, count); var before = snapshot(db, true);
            assertThrows(FlywayException.class, () -> db.flyway("9").migrate());
            assertRollback(db, before, "0");
            assertEquals("1", scalar(db, "SELECT count(*) FROM projectflow.chat_conversations"));
            assertEquals(Integer.toString(count), scalar(db, "SELECT count(*) FROM projectflow.chat_participants"));
        }
    }
    @Test void duplicatePairsAbortWithoutMergingConversationsOrMessages() throws Exception {
        var db = database("8"); seed(db); UUID first = direct(db, 2), second = direct(db, 2);
        message(db, first, A); message(db, second, B); var before = snapshot(db, true);
        assertThrows(FlywayException.class, () -> db.flyway("9").migrate());
        assertRollback(db, before, "2");
        assertEquals("2", scalar(db, "SELECT count(*) FROM projectflow.chat_conversations"));
        assertEquals("4", scalar(db, "SELECT count(*) FROM projectflow.chat_participants"));
    }
    @Test void finalConstraintsEnforcePairOrderingShapeUniquenessAndSenderReference() throws Exception {
        var db = database("9"); seed(db); UUID chat = UUID.randomUUID();
        String insert = "INSERT INTO projectflow.chat_conversations(id,organization_id,kind,created_by,direct_user_low,direct_user_high) VALUES (?,?,'DIRECT',?,?,?)";
        var reversed = assertThrows(SQLException.class, () -> execute(db, insert, chat, ORG, A, A, B));
        assertEquals("23514", reversed.getSQLState());
        var equal = assertThrows(SQLException.class, () -> execute(db, insert, chat, ORG, A, A, A));
        assertEquals("23514", equal.getSQLState());
        var missing = assertThrows(SQLException.class, () -> execute(db, insert, chat, ORG, A, null, null));
        assertEquals("23514", missing.getSQLState());
        execute(db, insert, chat, ORG, A, B, A);
        var duplicate = assertThrows(SQLException.class, () -> execute(db, insert, UUID.randomUUID(), ORG, A, B, A));
        assertEquals("23505", duplicate.getSQLState());
        var shaped = assertThrows(SQLException.class, () -> execute(db, "INSERT INTO projectflow.chat_conversations(organization_id,kind,name,created_by,direct_user_low,direct_user_high) VALUES (?,'ORGANIZATION','Group',?,?,?)", ORG, A, B, A));
        assertEquals("23514", shaped.getSQLState());
        // The database now references the retained profile; service participation remains separately enforced.
        message(db, chat, A);
        var orphan = assertThrows(SQLException.class, () -> message(db, chat, UUID.randomUUID()));
        assertEquals("23503", orphan.getSQLState());
    }
    @Test void messagingV10PreservesPopulatedV9HistoryAndReadPosition() throws Exception {
        var db=database("8");seed(db);UUID c=direct(db,2);UUID m=message(db,c,A);db.flyway("9").migrate();
        execute(db,"UPDATE projectflow.chat_participants SET last_read_at=clock_timestamp() WHERE conversation_id=? AND user_id=?",c,B);
        String prior=scalar(db,"SELECT md5(string_agg(row_to_json(h)::text,',' ORDER BY installed_rank)) FROM projectflow.flyway_schema_history h WHERE version::int<=9");
        String body=scalar(db,"SELECT body FROM projectflow.chat_messages");
        assertEquals(1,db.flyway("10").migrate().migrationsExecuted);db.flyway("10").validate();
        assertEquals("-1846814250",scalar(db,"SELECT checksum FROM projectflow.flyway_schema_history WHERE version='10' AND success"));
        assertEquals(prior,scalar(db,"SELECT md5(string_agg(row_to_json(h)::text,',' ORDER BY installed_rank)) FROM projectflow.flyway_schema_history h WHERE version::int<=9"));
        assertEquals(body,scalar(db,"SELECT body FROM projectflow.chat_messages WHERE id='"+m+"'"));
        assertEquals("1",scalar(db,"SELECT message_seq FROM projectflow.chat_messages WHERE id='"+m+"'"));
        assertEquals("1",scalar(db,"SELECT last_read_seq FROM projectflow.chat_participants WHERE conversation_id='"+c+"' AND user_id='"+B+"'"));
        assertEquals("1",scalar(db,"SELECT count(*) FROM projectflow.chat_conversations WHERE is_default"));
        var visibility = assertThrows(SQLException.class,()->execute(db,"UPDATE projectflow.chat_conversations SET visibility=NULL WHERE is_default"));
        assertEquals("23514",visibility.getSQLState());
        var requestHash = assertThrows(SQLException.class,()->execute(db,"INSERT INTO projectflow.chat_messages(organization_id,conversation_id,sender_id,body,message_seq,request_id) VALUES (?,?,?,'Invalid request hash',2,?)",ORG,c,A,UUID.randomUUID()));
        assertEquals("23514",requestHash.getSQLState());
        assertEquals(0,db.flyway("10").migrate().migrationsExecuted);
    }

}
