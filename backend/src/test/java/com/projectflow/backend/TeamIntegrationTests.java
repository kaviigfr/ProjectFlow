package com.projectflow.backend;

import java.sql.DriverManager;
import org.springframework.http.HttpStatus;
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
    "app.invitations.mode=development", "app.invitations.site-url=http://localhost:3000",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"
})
@AutoConfigureMockMvc
@org.springframework.test.context.ActiveProfiles("dev")
class TeamIntegrationTests {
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
            statement.execute("CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT, email_confirmed_at TIMESTAMPTZ)");
        }
        final String jdbcUrl = url, user = username, secret = password;
        registry.add("spring.datasource.url", () -> jdbcUrl);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> secret);
    }
    @AfterAll static void stopDatabase() { if (container != null) container.stop(); }
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    private UUID owner, admin, member, invited, outsider, org, otherOrg;
    @Autowired com.projectflow.backend.team.TeamService team;
    private RequestPostProcessor as(UUID user) { return jwt().jwt(token -> token.subject(user.toString()).claim("email", "forged@example.test").claim("user_metadata", java.util.Map.of("email_verified", true))); }
    private UUID user(String email, boolean verified) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO auth.users (id, email, email_confirmed_at) VALUES (?, ?, CASE WHEN ? THEN now() ELSE NULL END)", id, email, verified);
        jdbc.update("INSERT INTO projectflow.app_users (id, full_name) VALUES (?, ?)", id, email.split("@")[0]);
        return id;
    }
    private UUID organization(UUID creator) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO projectflow.organizations (id, name, slug, created_by) VALUES (?, 'Team', ?, ?)", id, id.toString(), creator);
        membership(id, creator, "OWNER"); return id;
    }
    private void membership(UUID organization, UUID user, String role) {
        jdbc.update("INSERT INTO projectflow.organization_memberships (organization_id, user_id, role) VALUES (?, ?, ?)", organization, user, role);
    }
    @BeforeEach void reset() {
        jdbc.execute("TRUNCATE projectflow.organizations, projectflow.app_users, auth.users CASCADE");
        owner = user("owner@example.test", true); admin = user("admin@example.test", true);
        member = user("member@example.test", true); invited = user("invitee@example.test", true); outsider = user("outsider@example.test", true);
        org = organization(owner); otherOrg = organization(outsider);
        membership(org, admin, "ADMIN"); membership(org, member, "MEMBER");
    }
    private String invites(UUID organization) { return "/api/v1/organizations/" + organization + "/invitations"; }
    private String members(UUID organization, UUID user) { return "/api/v1/organizations/" + organization + "/members/" + user; }
    private com.projectflow.backend.team.TeamService.Created invite(String role) { return team.invite(org, owner, "invitee@example.test", role); }
    private String token(com.projectflow.backend.team.TeamService.Created created) { return created.developmentLink().split("#token=")[1]; }
    private org.springframework.test.web.servlet.ResultActions accept(String token, UUID user) throws Exception {
        return mvc.perform(post("/api/v1/invitations/accept").with(as(user)).contentType("application/json").content("{\"token\":\"" + token + "\"}"));
    }
    @Test void tokensAreRandomHashedAndNeverListed() throws Exception {
        var created = team.invite(org, owner, "INVITEE@example.test", "MEMBER");
        String token = token(created);
        assertEquals(43, token.length());
        assertEquals("invitee@example.test", created.invitation().email());
        assertEquals(com.projectflow.backend.team.TeamService.hash(token), jdbc.queryForObject("SELECT token_hash FROM projectflow.organization_invitations WHERE id = ?", String.class, created.invitation().id()));
        assertFalse(jdbc.queryForMap("SELECT * FROM projectflow.organization_invitations WHERE id = ?", created.invitation().id()).toString().contains(token));
        String body = mvc.perform(get(invites(org)).with(as(admin))).andExpect(status().isOk()).andExpect(jsonPath("$.items[0].tokenHash").doesNotExist())
                .andExpect(jsonPath("$.items[0].createdBy").doesNotExist()).andReturn().getResponse().getContentAsString();
        assertFalse(body.contains(token)); assertFalse(created.toString().contains(token));
        team.revoke(org, created.invitation().id(), owner);
        assertNotEquals(token, token(invite("MEMBER")));
    }
    @Test void inviteRolesAndTenantBoundariesAreEnforced() throws Exception {
        for (UUID actor : new UUID[]{member, outsider}) {
            mvc.perform(post(invites(org)).with(as(actor)).contentType("application/json").content("{\"email\":\"invitee@example.test\",\"role\":\"MEMBER\"}"))
                    .andExpect(actor.equals(member) ? status().isForbidden() : status().isNotFound());
            mvc.perform(get(invites(org)).with(as(actor))).andExpect(actor.equals(member) ? status().isForbidden() : status().isNotFound());
        }
        mvc.perform(post(invites(org)).with(as(admin)).contentType("application/json").content("{\"email\":\"invitee@example.test\",\"role\":\"ADMIN\"}")).andExpect(status().isForbidden());
        mvc.perform(post(invites(org)).with(as(admin)).contentType("application/json").content("{\"email\":\"invitee@example.test\",\"role\":\"MEMBER\"}"))
                .andExpect(status().isCreated());
        var id = jdbc.queryForObject("SELECT id FROM projectflow.organization_invitations", UUID.class);
        mvc.perform(delete(invites(otherOrg) + "/" + id).with(as(outsider))).andExpect(status().isNotFound());
        mvc.perform(patch(members(otherOrg, member)).with(as(outsider)).contentType("application/json").content("{\"role\":\"ADMIN\"}")).andExpect(status().isNotFound());
        mvc.perform(delete(members(otherOrg, member)).with(as(outsider))).andExpect(status().isNotFound());
    }
    @Test void acceptanceUsesVerifiedDatabaseEmailInsteadOfClaims() throws Exception {
        String token = token(invite("ADMIN"));
        accept(token, outsider).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("INVITATION_EMAIL_MISMATCH"));
        jdbc.update("UPDATE auth.users SET email_confirmed_at = NULL WHERE id = ?", invited);
        accept(token, invited).andExpect(status().isForbidden());
        jdbc.update("UPDATE auth.users SET email_confirmed_at = now(), email = 'INVITEE@example.test' WHERE id = ?", invited);
        accept(token, invited).andExpect(status().isOk()).andExpect(jsonPath("$.organizationId").value(org.toString()));
        assertEquals("ADMIN", jdbc.queryForObject("SELECT role FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?", String.class, org, invited));
        accept(token, invited).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INVITATION_USED"));
    }
    @Test void expiredRevokedAndUnknownTokensCannotBeAccepted() throws Exception {
        var created = invite("MEMBER");
        jdbc.update("UPDATE projectflow.organization_invitations SET created_at = now() - interval '10 days', expires_at = now() - interval '1 day' WHERE id = ?", created.invitation().id());
        accept(token(created), invited).andExpect(status().isGone());
        var replacement = invite("MEMBER");
        team.revoke(org, replacement.invitation().id(), admin);
        accept(token(replacement), invited).andExpect(status().isGone());
        accept("x".repeat(43), invited).andExpect(status().isNotFound());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships WHERE user_id = ?", Integer.class, invited));
    }
    @Test void duplicateInvitationsAndMembershipCannotEscalate() throws Exception {
        var created = invite("ADMIN");
        mvc.perform(post(invites(org)).with(as(owner)).contentType("application/json").content("{\"email\":\"INVITEE@example.test\",\"role\":\"MEMBER\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INVITATION_PENDING"));
        membership(org, invited, "MEMBER");
        accept(token(created), invited).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ALREADY_MEMBER"));
        assertEquals("MEMBER", jdbc.queryForObject("SELECT role FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?", String.class, org, invited));
        mvc.perform(post(invites(org)).with(as(owner)).contentType("application/json").content("{\"email\":\"member@example.test\",\"role\":\"ADMIN\"}"))
                .andExpect(status().isConflict());
    }
    @Test void acceptanceIsAtomicUnderConcurrentRequests() throws Exception {
        String token = token(invite("MEMBER"));
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Integer> attempt = () -> { start.await(); return accept(token, invited).andReturn().getResponse().getStatus(); };
            var first = executor.submit(attempt); var second = executor.submit(attempt); start.countDown();
            assertEquals(java.util.Set.of(200, 409), java.util.Set.of(first.get(15, java.util.concurrent.TimeUnit.SECONDS), second.get(15, java.util.concurrent.TimeUnit.SECONDS)));
        }
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships WHERE user_id = ? AND organization_id = ?", Integer.class, invited, org));
        assertNotNull(jdbc.queryForObject("SELECT accepted_at FROM projectflow.organization_invitations", java.time.OffsetDateTime.class));
    }
    @Test void adminCannotEscalateOrManageOwnersAndAdmins() throws Exception {
        var invitation = invite("ADMIN");
        mvc.perform(delete(invites(org) + "/" + invitation.invitation().id()).with(as(admin))).andExpect(status().isForbidden());
        for (UUID target : new UUID[]{owner, admin, member}) {
            for (String role : new String[]{"OWNER", "ADMIN"}) mvc.perform(patch(members(org, target)).with(as(admin)).contentType("application/json").content("{\"role\":\"" + role + "\"}"))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(delete(members(org, owner)).with(as(admin))).andExpect(status().isForbidden());
        mvc.perform(delete(members(org, admin)).with(as(admin))).andExpect(status().isForbidden());
        mvc.perform(delete(members(org, member)).with(as(admin))).andExpect(status().isNoContent());
    }
    @Test void lastOwnerCannotBeRemovedOrDemotedAndOwnershipCanBeGranted() throws Exception {
        mvc.perform(delete(members(org, owner)).with(as(owner))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("LAST_OWNER"));
        mvc.perform(patch(members(org, owner)).with(as(owner)).contentType("application/json").content("{\"role\":\"MEMBER\"}"))
                .andExpect(status().isConflict());
        mvc.perform(patch(members(org, member)).with(as(owner)).contentType("application/json").content("{\"role\":\"OWNER\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("OWNER"));
        mvc.perform(patch(members(org, owner)).with(as(owner)).contentType("application/json").content("{\"role\":\"MEMBER\"}"))
                .andExpect(status().isOk());
        mvc.perform(delete(members(org, member)).with(as(member))).andExpect(status().isConflict());
    }
    @Test void concurrentOwnerDemotionsLeaveAnOwner() throws Exception {
        membership(org, invited, "OWNER");
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> { start.await(); return mvc.perform(patch(members(org, owner)).with(as(owner)).contentType("application/json").content("{\"role\":\"MEMBER\"}")).andReturn().getResponse().getStatus(); });
            var second = executor.submit(() -> { start.await(); return mvc.perform(patch(members(org, invited)).with(as(invited)).contentType("application/json").content("{\"role\":\"MEMBER\"}")).andReturn().getResponse().getStatus(); });
            start.countDown();
            assertEquals(java.util.Set.of(200,409),java.util.Set.of(first.get(15, java.util.concurrent.TimeUnit.SECONDS),second.get(15, java.util.concurrent.TimeUnit.SECONDS)));
        }
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships WHERE organization_id = ? AND role = 'OWNER'",Integer.class,org));
    }
    @Test void removingInviterOrDemotingInvalidatesPendingAuthority() throws Exception {
        var invitation = invite("ADMIN");
        team.changeRole(org, member, owner, "OWNER");
        team.changeRole(org, owner, member, "ADMIN");
        accept(token(invitation), invited).andExpect(status().isGone());
        team.revoke(org, invitation.invitation().id(), member);
        var memberInvite = team.invite(org, admin, "invitee@example.test", "MEMBER");
        team.remove(org, admin, member);
        accept(token(memberInvite), invited).andExpect(status().isGone());
    }
    @Test void removalUnassignsTasksAndRevokesScope() throws Exception {
        UUID project = jdbc.queryForObject("INSERT INTO projectflow.projects (organization_id, name, created_by) VALUES (?, 'Project', ?) RETURNING id",UUID.class,org,owner);
        jdbc.update("INSERT INTO projectflow.tasks (organization_id, project_id, title, assignee_id, created_by) VALUES (?, ?, 'Task', ?, ?)",org,project,member,owner);
        team.remove(org,member,owner);
        assertNull(jdbc.queryForObject("SELECT assignee_id FROM projectflow.tasks",UUID.class));
        mvc.perform(get("/api/v1/organizations/"+org+"/members").with(as(member))).andExpect(status().isNotFound());
    }
    @Test void invalidAndUnauthenticatedInputsFailClosed() throws Exception {
        mvc.perform(get(invites(org))).andExpect(status().isUnauthorized());
        mvc.perform(post(invites(org)).contentType("application/json").content("{}")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/invitations/accept").contentType("application/json").content("{}")).andExpect(status().isUnauthorized());
        for (String body : new String[]{"{}", "{\"email\":\"bad\",\"role\":\"MEMBER\"}", "{\"email\":\"a@example.test\",\"role\":\"OWNER\"}", "{\"email\":\"a@example.test\",\"role\":\"MEMBER\",\"createdBy\":\""+owner+"\"}"})
            mvc.perform(post(invites(org)).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        for (String body : new String[]{"{}", "{\"token\":\"bad\"}", "{\"token\":\""+"x".repeat(43)+"\",\"role\":\"OWNER\"}", "{\"token\":\""+"x".repeat(43)+"\",\"userId\":\""+invited+"\"}"})
            mvc.perform(post("/api/v1/invitations/accept").with(as(invited)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
    }
    @Autowired com.projectflow.backend.collaboration.CollaborationService collaboration;
    @Autowired com.projectflow.backend.user.UserService users;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Autowired com.projectflow.backend.team.outbox.InvitationOutbox outbox;
    @Test void failedDeliveryRollsBackAndMissingProfilesDoNotConsumeInvitations() throws Exception {
        var delivered = new java.util.concurrent.atomic.AtomicBoolean();
        var failing = new com.projectflow.backend.team.TeamService(jdbc, users, new com.projectflow.backend.team.InvitationDelivery() {
            // Admit this synthetic provider so delivery still fails inside the creation transaction.
            @Override public void requireAvailable() {}
            @Override public String deliver(String email, String token) {
                delivered.set(true);
                throw new com.projectflow.backend.api.ApiException(HttpStatus.SERVICE_UNAVAILABLE, "INVITATION_DELIVERY_UNAVAILABLE", "Unavailable");
            }
        }, collaboration, outbox, transactions);
        assertThrows(com.projectflow.backend.api.ApiException.class, () -> failing.invite(org, owner, "invitee@example.test", "MEMBER"));
        assertTrue(delivered.get());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_invitations", Integer.class));
        var created = invite("MEMBER");
        jdbc.update("DELETE FROM projectflow.app_users WHERE id = ?", invited);
        accept(token(created), invited).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PROFILE_NOT_FOUND"));
        assertNull(jdbc.queryForObject("SELECT accepted_at FROM projectflow.organization_invitations", java.time.OffsetDateTime.class));
    }

}
