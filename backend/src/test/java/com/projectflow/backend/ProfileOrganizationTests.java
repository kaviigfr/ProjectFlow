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
import org.testcontainers.postgresql.PostgreSQLContainer;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "logging.level.root=WARN", "debug=false", "spring.devtools.add-properties=false",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"
})
@AutoConfigureMockMvc
class ProfileOrganizationTests {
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
    private UUID alice;
    private UUID bob;
    private RequestPostProcessor as(UUID user) { return jwt().jwt(token -> token.subject(user.toString())); }
    @BeforeEach void reset() {
        jdbc.execute("DROP TRIGGER IF EXISTS reject_owner ON projectflow.organization_memberships");
        jdbc.execute("TRUNCATE projectflow.organization_memberships, projectflow.organizations, projectflow.app_users, auth.users CASCADE");
        alice = UUID.randomUUID(); bob = UUID.randomUUID();
        jdbc.update("INSERT INTO auth.users (id) VALUES (?), (?)", alice, bob);
    }
    private void provision(UUID user) throws Exception {
        mvc.perform(post("/api/v1/users/me").with(as(user)).contentType("application/json")
                .content("{\"fullName\":\"Alice Example\"}")).andExpect(status().isOk());
    }
    private UUID create(UUID user, String slug) throws Exception {
        String body = mvc.perform(post("/api/v1/organizations").with(as(user)).contentType("application/json")
                .content("{\"name\":\"Example Team\",\"slug\":\"" + slug + "\"}"))
                .andExpect(status().isCreated()).andExpect(header().exists("Location"))
                .andExpect(jsonPath("$.createdBy").value(user.toString())).andReturn().getResponse().getContentAsString();
        return UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(body).get("id").asText());
    }
    @Test void provisioningIsIdempotentAndDoesNotOverwriteProfile() throws Exception {
        mvc.perform(get("/api/v1/users/me/profile").with(as(alice))).andExpect(status().isNotFound());
        provision(alice);
        var before = jdbc.queryForMap("SELECT * FROM projectflow.app_users WHERE id = ?", alice);
        mvc.perform(post("/api/v1/users/me").with(as(alice)).contentType("application/json")
                .content("{\"fullName\":\"Changed Name\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fullName").value("Alice Example"));
        assertEquals(before, jdbc.queryForMap("SELECT * FROM projectflow.app_users WHERE id = ?", alice));
        mvc.perform(get("/api/v1/users/me/profile").with(as(alice)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(alice.toString()));
        mvc.perform(get("/api/v1/users/me/profile").with(as(bob))).andExpect(status().isNotFound());
    }
    @Test void organizationCreationMakesOwnerAndScopesReadsToMembership() throws Exception {
        provision(alice); provision(bob);
        UUID organization = create(alice, "alice-team");
        assertEquals("OWNER", jdbc.queryForObject("SELECT role FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?", String.class, organization, alice));
        create(bob, "bob-team");
        mvc.perform(get("/api/v1/organizations").with(as(alice)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(organization.toString()));
        mvc.perform(get("/api/v1/organizations/" + organization).with(as(alice))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/organizations/" + organization).with(as(bob)))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
        mvc.perform(get("/api/v1/organizations/" + UUID.randomUUID()).with(as(bob)))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("ORGANIZATION_NOT_FOUND"));
        jdbc.update("INSERT INTO projectflow.organization_memberships (organization_id, user_id, role) VALUES (?, ?, 'MEMBER')", organization, bob);
        mvc.perform(get("/api/v1/organizations/" + organization).with(as(bob))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/organizations").with(as(bob))).andExpect(jsonPath("$.items.length()").value(2));
    }
    @Test void organizationListReportsOnlyTheCallersCurrentMembershipRole() throws Exception {
        provision(alice); provision(bob);
        UUID organization = create(alice, "role-test");
        mvc.perform(get("/api/v1/organizations").with(as(alice))).andExpect(jsonPath("$.items[0].membershipRole").value("OWNER"));
        jdbc.update("INSERT INTO projectflow.organization_memberships (organization_id, user_id, role) VALUES (?, ?, 'MEMBER')", organization, bob);
        mvc.perform(get("/api/v1/organizations").with(as(bob))).andExpect(jsonPath("$.items[0].membershipRole").value("MEMBER"));
        jdbc.update("UPDATE projectflow.organization_memberships SET role = 'ADMIN' WHERE organization_id = ? AND user_id = ?", organization, bob);
        mvc.perform(get("/api/v1/organizations").with(as(bob))).andExpect(jsonPath("$.items[0].membershipRole").value("ADMIN"));
    }
    @Test void duplicateSlugIsSafeAndDoesNotCreateExtraMembership() throws Exception {
        provision(alice); provision(bob); create(alice, "shared-slug");
        mvc.perform(post("/api/v1/organizations").with(as(bob)).contentType("application/json")
                .content("{\"name\":\"Other\",\"slug\":\"shared-slug\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SLUG_ALREADY_EXISTS"));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.organizations", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships", Integer.class));
    }
    @Test void missingProfilePreventsOrganizationCreation() throws Exception {
        mvc.perform(post("/api/v1/organizations").with(as(alice)).contentType("application/json")
                .content("{\"name\":\"Team\",\"slug\":\"team\"}"))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PROFILE_NOT_FOUND"));
        mvc.perform(get("/api/v1/organizations").with(as(alice))).andExpect(jsonPath("$.items.length()").value(0));
    }
    @Test void allNewEndpointsRequireAuthentication() throws Exception {
        mvc.perform(post("/api/v1/users/me").contentType("application/json").content("{\"fullName\":\"Alice\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/users/me/profile")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/organizations").contentType("application/json").content("{\"name\":\"Team\",\"slug\":\"team\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/organizations")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/organizations/" + UUID.randomUUID())).andExpect(status().isUnauthorized());
    }
    @Test void invalidProfileInputIsRejected() throws Exception {
        for (String body : new String[]{"{}", "{\"fullName\":null}", "{\"fullName\":\"   \"}",
                "{\"fullName\":\"" + "a".repeat(151) + "\"}", "{", "{\"fullName\":\"Alice\",\"id\":\"" + bob + "\"}"}) {
            mvc.perform(post("/api/v1/users/me").with(as(alice)).contentType("application/json").content(body))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"));
        }
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.app_users", Integer.class));
    }
    @Test void invalidOrganizationInputAndPrivilegedFieldsAreRejected() throws Exception {
        provision(alice);
        for (String slug : new String[]{"", " ", "UPPER", "-leading", "trailing-", "two--hyphens", "a_b", "a".repeat(101)}) {
            mvc.perform(post("/api/v1/organizations").with(as(alice)).contentType("application/json")
                    .content("{\"name\":\"Team\",\"slug\":\"" + slug + "\"}"))
                    .andExpect(status().isBadRequest());
        }
        for (String name : new String[]{"", "   ", "a".repeat(151)}) {
            mvc.perform(post("/api/v1/organizations").with(as(alice)).contentType("application/json")
                    .content("{\"name\":\"" + name + "\",\"slug\":\"team\"}"))
                    .andExpect(status().isBadRequest());
        }
        for (String field : new String[]{"createdBy", "created_by", "userId", "role", "membershipId"}) {
            mvc.perform(post("/api/v1/organizations").with(as(alice)).contentType("application/json")
                    .content("{\"name\":\"Team\",\"slug\":\"team\",\"" + field + "\":\"injected\"}"))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/v1/organizations/not-a-uuid").with(as(alice))).andExpect(status().isBadRequest());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.organizations", Integer.class));
    }
    @Test void foreignKeyFailureReturnsSafeError() throws Exception {
        mvc.perform(post("/api/v1/users/me").with(as(UUID.randomUUID())).contentType("application/json")
                .content("{\"fullName\":\"Missing Auth User\"}"))
                .andExpect(status().isConflict())
                .andExpect(content().json("{\"code\":\"PROFILE_IDENTITY_CONFLICT\",\"message\":\"The authenticated account could not be linked to the application database. Contact support.\"}"));
    }
    @Test void concurrentProvisioningKeepsOneUnchangedProfile() throws Exception {
        var gate = new java.util.concurrent.CyclicBarrier(2);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> {
                gate.await(10, java.util.concurrent.TimeUnit.SECONDS);
                return mvc.perform(post("/api/v1/users/me").with(as(alice)).contentType("application/json")
                        .content("{\"fullName\":\"First Name\"}"))
                        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            });
            var second = executor.submit(() -> {
                gate.await(10, java.util.concurrent.TimeUnit.SECONDS);
                return mvc.perform(post("/api/v1/users/me").with(as(alice)).contentType("application/json")
                        .content("{\"fullName\":\"Second Name\"}"))
                        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            });
            assertEquals(first.get(15, java.util.concurrent.TimeUnit.SECONDS),
                    second.get(15, java.util.concurrent.TimeUnit.SECONDS));
        }
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.app_users", Integer.class));
    }
    @Test void concurrentDuplicateSlugsCreateExactlyOneOrganizationAndOwner() throws Exception {
        provision(alice); provision(bob);
        var gate = new java.util.concurrent.CyclicBarrier(2);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var results = new java.util.ArrayList<java.util.concurrent.Future<Integer>>();
            for (UUID user : new UUID[]{alice, bob}) {
                results.add(executor.submit(() -> {
                    gate.await(10, java.util.concurrent.TimeUnit.SECONDS);
                    return mvc.perform(post("/api/v1/organizations").with(as(user)).contentType("application/json")
                            .content("{\"name\":\"Team\",\"slug\":\"same-team\"}"))
                            .andReturn().getResponse().getStatus();
                }));
            }
            var statuses = new java.util.ArrayList<Integer>();
            for (var result : results) statuses.add(result.get(15, java.util.concurrent.TimeUnit.SECONDS));
            statuses.sort(Integer::compareTo);
            assertEquals(java.util.List.of(201, 409), statuses);
        }
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.organizations", Integer.class));
        assertEquals(1, jdbc.queryForObject("""
                SELECT count(*) FROM projectflow.organization_memberships m
                JOIN projectflow.organizations o ON o.id = m.organization_id
                WHERE m.user_id = o.created_by AND m.role = 'OWNER'
                """, Integer.class));
    }
    @Test void membershipFailureRollsBackOrganization() throws Exception {
        provision(alice);
        jdbc.execute("""
                CREATE OR REPLACE FUNCTION projectflow.reject_owner() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN RAISE check_violation USING MESSAGE = 'private database detail'; END $$
                """);
        jdbc.execute("CREATE TRIGGER reject_owner BEFORE INSERT ON projectflow.organization_memberships FOR EACH ROW EXECUTE FUNCTION projectflow.reject_owner()");
        try {
            mvc.perform(post("/api/v1/organizations").with(as(alice)).contentType("application/json")
                    .content("{\"name\":\"Team\",\"slug\":\"team\"}"))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DATA_CONFLICT"));
            assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.organizations", Integer.class));
        } finally { jdbc.execute("DROP TRIGGER reject_owner ON projectflow.organization_memberships"); }
    }
}
