package com.projectflow.backend;

import java.sql.DriverManager;
import java.util.UUID;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.dao.DataIntegrityViolationException;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(properties = {
    "logging.level.root=WARN", "debug=false", "spring.devtools.add-properties=false",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"
})
@AutoConfigureMockMvc
class ProjectIntegrationTests {
    private static PostgreSQLContainer container;
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) throws Exception {
        String url = System.getProperty("test.database.url");
        String username = System.getProperty("test.database.username", "postgres");
        String password = System.getProperty("test.database.password", "postgres");
        if (url == null) {
            container = new PostgreSQLContainer("postgres:17-alpine");
            container.start();
            url = container.getJdbcUrl(); username = container.getUsername(); password = container.getPassword();
        }
        // Supabase owns auth.users in production. Only emulate its referenced key in this isolated test DB.
        try (var connection = DriverManager.getConnection(url, username, password);
             var statement = connection.createStatement()) {
            statement.execute("CREATE SCHEMA IF NOT EXISTS auth");
            statement.execute("CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY)");
        }
        final String jdbcUrl = url, user = username, secret = password;
        registry.add("spring.datasource.url", () -> jdbcUrl);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> secret);
    }
    @AfterAll static void stopDatabase() { if (container != null) container.stop(); }
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    private UUID owner, admin, member, outsider, otherOwner, organization, otherOrganization;
    private RequestPostProcessor as(UUID user) { return jwt().jwt(token -> token.subject(user.toString())); }
    private String base(UUID org) { return "/api/v1/organizations/" + org + "/projects"; }
    private String base() { return base(organization); }
    private UUID user(String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO auth.users (id) VALUES (?)", id);
        jdbc.update("INSERT INTO projectflow.app_users (id, full_name) VALUES (?, ?)", id, name);
        return id;
    }
    private UUID organization(UUID creator, String slug) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO projectflow.organizations (id, name, slug, created_by) VALUES (?, ?, ?, ?)", id, slug, slug, creator);
        membership(id, creator, "OWNER");
        return id;
    }
    private void membership(UUID org, UUID user, String role) {
        jdbc.update("INSERT INTO projectflow.organization_memberships (organization_id, user_id, role) VALUES (?, ?, ?)", org, user, role);
    }
    @BeforeEach void reset() {
        jdbc.execute("DROP TRIGGER IF EXISTS reject_project ON projectflow.projects");
        jdbc.execute("TRUNCATE projectflow.projects, projectflow.organization_memberships, projectflow.organizations, projectflow.app_users, auth.users CASCADE");
        owner = user("Owner"); admin = user("Admin"); member = user("Member"); outsider = user("Outsider"); otherOwner = user("Other Owner");
        organization = organization(owner, "first-org"); otherOrganization = organization(otherOwner, "other-org");
        membership(organization, admin, "ADMIN"); membership(organization, member, "MEMBER");
    }
    private UUID create(UUID org, UUID user, String body) throws Exception {
        String response = mvc.perform(post(base(org)).with(as(user)).contentType("application/json").content(body))
                .andExpect(status().isCreated()).andExpect(header().exists("Location"))
                .andExpect(jsonPath("$.organizationId").value(org.toString()))
                .andExpect(jsonPath("$.createdBy").value(user.toString())).andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        return id;
    }
    private UUID create() throws Exception { return create(organization, owner, "{\"name\":\"Project One\"}"); }
    @Test void ownerAndAdminCanCreateWithServerIdentityAndDefaultStatus() throws Exception {
        UUID id = create(organization, owner, "{\"name\":\"  Launch  \"}");
        mvc.perform(get(base() + "/" + id).with(as(member)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Launch"))
                .andExpect(jsonPath("$.status").value("PLANNED"))
                .andExpect(jsonPath("$.description").isEmpty())
                .andExpect(jsonPath("$.createdAt").exists()).andExpect(jsonPath("$.updatedAt").exists());
        UUID adminProject = create(organization, admin, "{\"name\":\"Admin Project\",\"description\":\"Plan\",\"status\":\"ACTIVE\"}");
        assertEquals(admin, jdbc.queryForObject("SELECT created_by FROM projectflow.projects WHERE id = ?", UUID.class, adminProject));
    }
    @Test void memberCanReadAndListButCannotCreateOrUpdate() throws Exception {
        mvc.perform(get(base()).with(as(member))).andExpect(status().isOk()).andExpect(content().json("{\"items\":[],\"nextCursor\":null,\"totalCount\":0}"));
        UUID id = create();
        mvc.perform(get(base()).with(as(member))).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].id").value(id.toString()));
        mvc.perform(get(base() + "/" + id).with(as(member))).andExpect(status().isOk());
        mvc.perform(post(base()).with(as(member)).contentType("application/json").content("{\"name\":\"Denied\"}"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PROJECT_WRITE_FORBIDDEN"));
        mvc.perform(patch(base() + "/" + id).with(as(member)).contentType("application/json").content("{\"status\":\"COMPLETED\"}"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PROJECT_WRITE_FORBIDDEN"));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.projects", Integer.class));
        assertEquals("PLANNED", jdbc.queryForObject("SELECT status FROM projectflow.projects WHERE id = ?", String.class, id));
    }
    @Test void allEndpointsRequireAuthentication() throws Exception {
        UUID id = create();
        mvc.perform(post(base()).contentType("application/json").content("{\"name\":\"Denied\"}")).andExpect(status().isUnauthorized());
        mvc.perform(get(base())).andExpect(status().isUnauthorized());
        mvc.perform(get(base() + "/" + id)).andExpect(status().isUnauthorized());
        mvc.perform(patch(base() + "/" + id).contentType("application/json").content("{\"name\":\"Denied\"}")).andExpect(status().isUnauthorized());
        mvc.perform(get(base()).header("Authorization", "Bearer invalid-token")).andExpect(status().isUnauthorized());
    }
    @Test void nonMembersReceiveSame404ForExistingAndUnknownOrganizations() throws Exception {
        UUID project = create();
        for (UUID org : new UUID[]{organization, UUID.randomUUID()}) {
            mvc.perform(get(base(org)).with(as(outsider))).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
            mvc.perform(get(base(org) + "/" + project).with(as(outsider))).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
            mvc.perform(post(base(org)).with(as(outsider)).contentType("application/json").content("{\"name\":\"Denied\"}"))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
            mvc.perform(patch(base(org) + "/" + project).with(as(outsider)).contentType("application/json").content("{\"name\":\"Denied\"}"))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
        }
    }
    @Test void projectsNeverLeakAcrossOrganizationsEvenForMembersOfBoth() throws Exception {
        UUID first = create();
        UUID other = create(otherOrganization, otherOwner, "{\"name\":\"Private Other Project\"}");
        membership(otherOrganization, owner, "ADMIN");
        for (UUID user : new UUID[]{owner, admin, member}) {
            mvc.perform(get(base() + "/" + other).with(as(user))).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PROJECT_NOT_FOUND"));
            mvc.perform(patch(base() + "/" + other).with(as(user)).contentType("application/json").content("{\"name\":\"Leaked\"}"))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PROJECT_NOT_FOUND"));
            mvc.perform(get(base()).with(as(user))).andExpect(jsonPath("$.items.length()").value(1))
                    .andExpect(jsonPath("$.items[0].id").value(first.toString()));
        }
        mvc.perform(get(base(otherOrganization) + "/" + first).with(as(owner))).andExpect(status().isNotFound());
        assertEquals("Private Other Project", jdbc.queryForObject("SELECT name FROM projectflow.projects WHERE id = ?", String.class, other));
    }
    @Test void ownerAndAdminPatchOnlySuppliedFieldsAndCanClearDescription() throws Exception {
        UUID id = create(organization, owner, "{\"name\":\"Original\",\"description\":\"Keep me\",\"status\":\"ACTIVE\"}");
        var before = jdbc.queryForMap("SELECT * FROM projectflow.projects WHERE id = ?", id);
        mvc.perform(patch(base() + "/" + id).with(as(admin)).contentType("application/json").content("{\"name\":\"  Renamed  \"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Renamed"))
                .andExpect(jsonPath("$.description").value("Keep me")).andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.createdBy").value(owner.toString()));
        mvc.perform(patch(base() + "/" + id).with(as(owner)).contentType("application/json").content("{\"description\":null,\"status\":\"ON_HOLD\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.description").isEmpty())
                .andExpect(jsonPath("$.name").value("Renamed")).andExpect(jsonPath("$.status").value("ON_HOLD"));
        var after = jdbc.queryForMap("SELECT * FROM projectflow.projects WHERE id = ?", id);
        assertEquals(before.get("created_at"), after.get("created_at"));
        assertEquals(before.get("created_by"), after.get("created_by"));
        assertEquals(before.get("organization_id"), after.get("organization_id"));
        assertTrue(((java.sql.Timestamp) after.get("updated_at")).after((java.sql.Timestamp) before.get("updated_at")));
    }
    @Test void allStatusesAreSupported() throws Exception {
        for (String value : new String[]{"PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"}) {
            UUID id = create(organization, admin, "{\"name\":\"Status Project\",\"status\":\"" + value + "\"}");
            mvc.perform(patch(base() + "/" + id).with(as(owner)).contentType("application/json").content("{\"status\":\"" + value + "\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value(value));
        }
    }
    @Test void invalidCreateInputsAreSafeAndDoNotWrite() throws Exception {
        String[] inputs = {"{}", "null", "[]", "{", "{\"name\":null}", "{\"name\":123}", "{\"name\":\"  \"}",
                "{\"name\":\"" + "x".repeat(151) + "\"}", "{\"name\":\"Valid\",\"description\":\"" + "x".repeat(5001) + "\"}",
                "{\"name\":\"Valid\",\"description\":12}", "{\"name\":\"Valid\",\"status\":\"INVALID\"}",
                "{\"name\":\"Valid\",\"status\":\"active\"}", "{\"name\":\"Valid\",\"status\":0}", "{\"name\":\"Valid\",\"status\":null}"};
        for (String input : inputs) {
            mvc.perform(post(base()).with(as(owner)).contentType("application/json").content(input))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"));
        }
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.projects", Integer.class));
    }
    @Test void invalidPatchesAreSafeAndDoNotChangeExistingProject() throws Exception {
        UUID id = create();
        var before = jdbc.queryForMap("SELECT * FROM projectflow.projects WHERE id = ?", id);
        String[] inputs = {"{}", "null", "[]", "{", "{\"name\":null}", "{\"name\":123}", "{\"name\":\"   \"}",
                "{\"name\":\"" + "x".repeat(151) + "\"}", "{\"description\":\"" + "x".repeat(5001) + "\"}",
                "{\"description\":false}", "{\"status\":null}", "{\"status\":0}", "{\"status\":\"active\"}", "{\"status\":\"INVALID\"}"};
        for (String input : inputs) {
            mvc.perform(patch(base() + "/" + id).with(as(admin)).contentType("application/json").content(input))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"));
        }
        assertEquals(before, jdbc.queryForMap("SELECT * FROM projectflow.projects WHERE id = ?", id));
    }
    @Test void unexpectedAndPrivilegedFieldsAreRejectedForCreateAndPatch() throws Exception {
        UUID id = create();
        for (String field : new String[]{"id", "organizationId", "organization_id", "createdBy", "created_by", "userId", "role", "membershipId", "updatedAt", "descriptionProvided", "unknown"}) {
            String body = "{\"name\":\"Injected\",\"" + field + "\":\"" + outsider + "\"}";
            mvc.perform(post(base()).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
            mvc.perform(patch(base() + "/" + id).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        }
        assertEquals("Project One", jdbc.queryForObject("SELECT name FROM projectflow.projects WHERE id = ?", String.class, id));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.projects", Integer.class));
    }
    @Test void malformedUuidsAndMissingProjectsReturnSafeErrors() throws Exception {
        mvc.perform(get("/api/v1/organizations/invalid/projects").with(as(owner))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"));
        mvc.perform(post("/api/v1/organizations/invalid/projects").with(as(owner)).contentType("application/json").content("{\"name\":\"Valid\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(base() + "/invalid").with(as(owner))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"));
        mvc.perform(patch(base() + "/invalid").with(as(owner)).contentType("application/json").content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isBadRequest());
        for (UUID user : new UUID[]{owner, member}) {
            mvc.perform(get(base() + "/" + UUID.randomUUID()).with(as(user))).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PROJECT_NOT_FOUND"));
            mvc.perform(patch(base() + "/" + UUID.randomUUID()).with(as(user)).contentType("application/json").content("{\"status\":\"ACTIVE\"}"))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PROJECT_NOT_FOUND"));
        }
    }
    @Test void maximumLengthsAndEmptyDescriptionAreSupported() throws Exception {
        UUID id = create(organization, owner, "{\"name\":\"" + "n".repeat(150) + "\",\"description\":\"" + "d".repeat(5000) + "\"}");
        mvc.perform(patch(base() + "/" + id).with(as(admin)).contentType("application/json").content("{\"description\":\"\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.description").value(""));
    }
    @Test void roleChangesAndRevocationAreHonoredOnNextRequest() throws Exception {
        UUID id = create();
        jdbc.update("UPDATE projectflow.organization_memberships SET role = 'MEMBER' WHERE organization_id = ? AND user_id = ?", organization, admin);
        mvc.perform(patch(base() + "/" + id).with(as(admin)).contentType("application/json").content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isForbidden());
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?", organization, member);
        mvc.perform(get(base() + "/" + id).with(as(member))).andExpect(status().isNotFound());
    }
    @Test void independentConcurrentPatchesPreserveBothChanges() throws Exception {
        UUID id = create();
        var gate = new java.util.concurrent.CyclicBarrier(2);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> {
                gate.await(10, java.util.concurrent.TimeUnit.SECONDS);
                mvc.perform(patch(base() + "/" + id).with(as(owner)).contentType("application/json").content("{\"name\":\"Concurrent Name\"}"))
                        .andExpect(status().isOk());
                return true;
            });
            var second = executor.submit(() -> {
                gate.await(10, java.util.concurrent.TimeUnit.SECONDS);
                mvc.perform(patch(base() + "/" + id).with(as(admin)).contentType("application/json").content("{\"description\":\"Concurrent Description\"}"))
                        .andExpect(status().isOk());
                return true;
            });
            assertTrue(first.get(15, java.util.concurrent.TimeUnit.SECONDS));
            assertTrue(second.get(15, java.util.concurrent.TimeUnit.SECONDS));
        }
        mvc.perform(get(base() + "/" + id).with(as(member))).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Concurrent Name"))
                .andExpect(jsonPath("$.description").value("Concurrent Description"))
                .andExpect(jsonPath("$.status").value("PLANNED"));
    }
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Autowired com.projectflow.backend.project.ProjectService projects;
    @Test void writeAuthorizationLockHoldsUntilCommit() throws Exception {
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(transaction -> {
            projects.create(organization, admin, new com.projectflow.backend.project.CreateProjectRequest("Locked Project", null, null));
            // An independent transaction cannot revoke the role while the project write is in flight.
            var error = assertThrows(java.sql.SQLException.class, () -> {
                try (var connection = jdbc.getDataSource().getConnection(); var settings = connection.createStatement()) {
                    settings.execute("SET lock_timeout = '200ms'");
                    try (var update = connection.prepareStatement("UPDATE projectflow.organization_memberships SET role = 'MEMBER' WHERE organization_id = ? AND user_id = ?")) {
                        update.setObject(1, organization); update.setObject(2, admin); update.executeUpdate();
                    }
                }
            });
            assertEquals("55P03", error.getSQLState());
        });
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.projects", Integer.class));
        // Commit releases the lock, and the next request must honor the changed role.
        jdbc.update("UPDATE projectflow.organization_memberships SET role = 'MEMBER' WHERE organization_id = ? AND user_id = ?", organization, admin);
        mvc.perform(post(base()).with(as(admin)).contentType("application/json").content("{\"name\":\"Denied\"}"))
                .andExpect(status().isForbidden());
    }
    @Test void databaseConstraintsRejectInvalidStatusBlankNameAndForeignKeys() {
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.projects (organization_id, name, status, created_by) VALUES (?, 'Valid', 'INVALID', ?)", organization, owner));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.projects (organization_id, name, created_by) VALUES (?, '   ', ?)", organization, owner));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.projects (organization_id, name, created_by) VALUES (?, 'Valid', ?)", UUID.randomUUID(), owner));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.projects (organization_id, name, created_by) VALUES (?, 'Valid', ?)", organization, UUID.randomUUID()));
    }
    @Test void organizationDeletionCascadesToProjects() throws Exception {
        create();
        jdbc.update("DELETE FROM projectflow.organizations WHERE id = ?", organization);
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.projects", Integer.class));
    }
    @Test void constraintFailuresReturnGenericErrorsAndRollBack() throws Exception {
        jdbc.execute("CREATE OR REPLACE FUNCTION projectflow.reject_project() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE check_violation USING MESSAGE = 'sensitive database internals'; END $$");
        jdbc.execute("CREATE TRIGGER reject_project BEFORE INSERT ON projectflow.projects FOR EACH ROW EXECUTE FUNCTION projectflow.reject_project()");
        try {
            mvc.perform(post(base()).with(as(owner)).contentType("application/json").content("{\"name\":\"Valid\"}"))
                    .andExpect(status().isConflict()).andExpect(content().json("{\"code\":\"DATA_CONFLICT\",\"message\":\"The request conflicts with existing data.\"}"));
            assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.projects", Integer.class));
        } finally { jdbc.execute("DROP TRIGGER reject_project ON projectflow.projects"); }
    }
}
