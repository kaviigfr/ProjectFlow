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
class TaskIntegrationTests {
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
    private UUID owner, admin, member, outsider, otherOwner, organization, otherOrganization, project, otherProject, siblingProject;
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
        project = project(organization, owner); otherProject = project(otherOrganization, otherOwner); siblingProject = project(organization, owner);
    }
    private UUID project(UUID org, UUID creator) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO projectflow.projects (id, organization_id, name, created_by) VALUES (?, ?, 'Test Project', ?)", id, org, creator);
        return id;
    }
    private String tasks(UUID org, UUID proj) { return base(org) + "/" + proj + "/tasks"; }
    private String tasks() { return tasks(organization, project); }
    private UUID create(UUID user, String body) throws Exception {
        String result = mvc.perform(post(tasks()).with(as(user)).contentType("application/json").content(body))
                .andExpect(status().isCreated()).andExpect(header().exists("Location"))
                .andExpect(jsonPath("$.organizationId").value(organization.toString()))
                .andExpect(jsonPath("$.projectId").value(project.toString()))
                .andExpect(jsonPath("$.createdBy").value(user.toString())).andReturn().getResponse().getContentAsString();
        return UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(result).get("id").asText());
    }
    private UUID assigned() throws Exception { return create(owner, "{\"title\":\"Assigned\",\"assigneeId\":\"" + member + "\"}"); }
    @Test void managersCreateAndDefaultsAreReturned() throws Exception {
        UUID id = create(owner, "{\"title\":\"  First Task  \"}");
        mvc.perform(get(tasks() + "/" + id).with(as(member))).andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("First Task")).andExpect(jsonPath("$.status").value("BACKLOG"))
                .andExpect(jsonPath("$.priority").value("MEDIUM")).andExpect(jsonPath("$.assigneeId").isEmpty())
                .andExpect(jsonPath("$.createdAt").exists());
        create(admin, "{\"title\":\"Admin task\",\"priority\":\"URGENT\",\"dueDate\":\"2027-02-28\",\"assigneeId\":\"" + owner + "\"}");
    }
    @Test void assignedMembersCanChangeOnlyStatusThroughEveryColumn() throws Exception {
        UUID id = assigned();
        for (String status : new String[]{"TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BACKLOG"}) {
            mvc.perform(patch(tasks() + "/" + id).with(as(member)).contentType("application/json").content("{\"status\":\"" + status + "\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value(status))
                    .andExpect(jsonPath("$.title").value("Assigned")).andExpect(jsonPath("$.assigneeId").value(member.toString()));
        }
        for (String input : new String[]{"{\"title\":\"Other\"}", "{\"description\":null}", "{\"assigneeId\":null}", "{\"priority\":\"LOW\"}", "{\"dueDate\":null}", "{\"status\":\"DONE\",\"title\":\"Assigned\"}"}) {
            mvc.perform(patch(tasks() + "/" + id).with(as(member)).contentType("application/json").content(input))
                    .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("TASK_WRITE_FORBIDDEN"));
        }
        mvc.perform(post(tasks()).with(as(member)).contentType("application/json").content("{\"title\":\"Denied\"}")).andExpect(status().isForbidden());
    }
    @Test void unassignedAndReassignedTasksCannotBeChangedByMember() throws Exception {
        UUID id = assigned();
        mvc.perform(patch(tasks() + "/" + id).with(as(owner)).contentType("application/json").content("{\"assigneeId\":null}"))
                .andExpect(status().isOk());
        mvc.perform(patch(tasks() + "/" + id).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(patch(tasks() + "/" + id).with(as(admin)).contentType("application/json").content("{\"assigneeId\":\"" + admin + "\"}"))
                .andExpect(status().isOk());
        mvc.perform(patch(tasks() + "/" + id).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}"))
                .andExpect(status().isForbidden());
    }
    @Test void managersCanEditAllFieldsAndClearOptionalFields() throws Exception {
        UUID id = assigned();
        Object createdAt = jdbc.queryForMap("SELECT created_at FROM projectflow.tasks WHERE id = ?", id).get("created_at");
        mvc.perform(patch(tasks() + "/" + id).with(as(admin)).contentType("application/json")
                .content("{\"title\":\" Updated \",\"description\":\"Details\",\"priority\":\"HIGH\",\"dueDate\":\"2027-01-02\",\"status\":\"IN_PROGRESS\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Updated")).andExpect(jsonPath("$.dueDate").value("2027-01-02"))
                .andExpect(jsonPath("$.assigneeId").value(member.toString()));
        mvc.perform(patch(tasks() + "/" + id).with(as(owner)).contentType("application/json").content("{\"description\":null,\"dueDate\":null,\"assigneeId\":null}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.description").isEmpty()).andExpect(jsonPath("$.dueDate").isEmpty())
                .andExpect(jsonPath("$.assigneeId").isEmpty()).andExpect(jsonPath("$.priority").value("HIGH"));
        assertEquals(createdAt, jdbc.queryForMap("SELECT created_at FROM projectflow.tasks WHERE id = ?", id).get("created_at"));
    }
    @Test void nonMembersAndUnknownOrganizationsAreHidden() throws Exception {
        UUID id = assigned();
        for (UUID org : new UUID[]{organization, UUID.randomUUID()}) {
            mvc.perform(get(tasks(org, project)).with(as(outsider))).andExpect(status().isNotFound());
            mvc.perform(get(tasks(org, project) + "/" + id).with(as(outsider))).andExpect(status().isNotFound());
            mvc.perform(post(tasks(org, project)).with(as(outsider)).contentType("application/json").content("{\"title\":\"Denied\"}")).andExpect(status().isNotFound());
            mvc.perform(patch(tasks(org, project) + "/" + id).with(as(outsider)).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isNotFound());
        }
    }
    @Test void taskAndProjectIdsNeverCrossScopesEvenForMembersOfBothOrganizations() throws Exception {
        UUID id = assigned(); membership(otherOrganization, owner, "ADMIN");
        for (String wrong : new String[]{tasks(otherOrganization, otherProject), tasks(organization, siblingProject), tasks(organization, otherProject)}) {
            mvc.perform(get(wrong + "/" + id).with(as(owner))).andExpect(status().isNotFound());
            mvc.perform(patch(wrong + "/" + id).with(as(owner)).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isNotFound());
        }
        mvc.perform(get(tasks(organization, siblingProject)).with(as(member))).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(tasks()).with(as(member))).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(post(tasks(organization, otherProject)).with(as(owner)).contentType("application/json").content("{\"title\":\"Denied\"}")).andExpect(status().isNotFound());
    }
    @Test void assignmentRejectsOutsidersAndUnknownUsersWithoutPartialWrites() throws Exception {
        UUID id = assigned();
        for (UUID candidate : new UUID[]{outsider, otherOwner, UUID.randomUUID()}) {
            mvc.perform(post(tasks()).with(as(owner)).contentType("application/json").content("{\"title\":\"Invalid\",\"assigneeId\":\"" + candidate + "\"}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_ASSIGNEE"));
            mvc.perform(patch(tasks() + "/" + id).with(as(admin)).contentType("application/json").content("{\"title\":\"Must not persist\",\"assigneeId\":\"" + candidate + "\"}"))
                    .andExpect(status().isBadRequest());
        }
        assertEquals("Assigned", jdbc.queryForObject("SELECT title FROM projectflow.tasks WHERE id = ?", String.class, id));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks", Integer.class));
    }
    @Test void removalOfMembershipUnassignsAndRevokesAccess() throws Exception {
        UUID id = assigned();
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?", organization, member);
        assertNull(jdbc.queryForObject("SELECT assignee_id FROM projectflow.tasks WHERE id = ?", UUID.class, id));
        mvc.perform(get(tasks()).with(as(member))).andExpect(status().isNotFound());
    }
    @Test void memberListIsScopedAndDoesNotExposeEmailOrAuthData() throws Exception {
        mvc.perform(get("/api/v1/organizations/" + organization + "/members").with(as(member)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(3))
                .andExpect(jsonPath("$.items[0].fullName").exists()).andExpect(jsonPath("$.items[0].role").exists())
                .andExpect(jsonPath("$.items[0].email").doesNotExist());
        mvc.perform(get("/api/v1/organizations/" + organization + "/members").with(as(outsider))).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/organizations/" + UUID.randomUUID() + "/members").with(as(owner))).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/organizations/" + organization + "/members")).andExpect(status().isUnauthorized());
    }
    @Test void allTaskEndpointsRequireAuthentication() throws Exception {
        UUID id = assigned();
        mvc.perform(get(tasks())).andExpect(status().isUnauthorized());
        mvc.perform(get(tasks() + "/" + id)).andExpect(status().isUnauthorized());
        mvc.perform(post(tasks()).contentType("application/json").content("{\"title\":\"No\"}")).andExpect(status().isUnauthorized());
        mvc.perform(patch(tasks() + "/" + id).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isUnauthorized());
    }
    @Test void invalidInputsAndPrivilegedFieldsAreRejected() throws Exception {
        UUID id = assigned();
        String[] invalid = {"{}", "null", "[]", "{", "{\"title\":null}", "{\"title\":123}", "{\"title\":\" \"}",
                "{\"title\":\"" + "x".repeat(151) + "\"}", "{\"description\":\"" + "d".repeat(5001) + "\"}",
                "{\"status\":null}", "{\"status\":\"ACTIVE\"}", "{\"status\":0}", "{\"priority\":\"INVALID\"}",
                "{\"dueDate\":\"2027-02-30\"}", "{\"dueDate\":\"0000-01-01\"}", "{\"assigneeId\":\"bad\"}"};
        for (String body : invalid) {
            mvc.perform(patch(tasks() + "/" + id).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        }
        for (String key : new String[]{"organizationId", "projectId", "createdBy", "userId", "role", "provided", "id", "updatedAt"}) {
            String body = "{\"title\":\"Valid\",\"" + key + "\":\"injected\"}";
            mvc.perform(post(tasks()).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
            mvc.perform(patch(tasks() + "/" + id).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        }
        mvc.perform(post(tasks()).with(as(owner)).contentType("application/json").content("{\"status\":\"TODO\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(tasks() + "/bad").with(as(owner))).andExpect(status().isBadRequest());
    }
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Autowired com.projectflow.backend.task.TaskService taskService;
    @Test void assignedMemberAuthorizationCannotRaceReassignment() throws Exception {
        UUID id = assigned();
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(transaction -> {
            taskService.update(organization, project, id, member,
                    com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("status", "IN_PROGRESS")));
            var error = assertThrows(java.sql.SQLException.class, () -> {
                try (var connection = jdbc.getDataSource().getConnection(); var settings = connection.createStatement()) {
                    settings.execute("SET lock_timeout = '200ms'");
                    try (var update = connection.prepareStatement("UPDATE projectflow.tasks SET assignee_id = ? WHERE id = ?")) {
                        update.setObject(1, owner); update.setObject(2, id); update.executeUpdate();
                    }
                }
            });
            assertEquals("55P03", error.getSQLState());
        });
        jdbc.update("UPDATE projectflow.tasks SET assignee_id = ? WHERE id = ?", owner, id);
        mvc.perform(patch(tasks() + "/" + id).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}"))
                .andExpect(status().isForbidden());
    }
    @Test void allPrioritiesAndMaximumLengthsAreSupported() throws Exception {
        for (String priority : new String[]{"LOW", "MEDIUM", "HIGH", "URGENT"}) {
            UUID id = create(admin, "{\"title\":\"" + "t".repeat(150) + "\",\"description\":\"" + "d".repeat(5000) + "\",\"priority\":\"" + priority + "\"}");
            mvc.perform(get(tasks() + "/" + id).with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.priority").value(priority));
        }
    }
    @Test void databaseConstraintsEnforceProjectScopeAndAssigneeMembership() {
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.tasks (organization_id, project_id, title, created_by) VALUES (?, ?, 'Bad scope', ?)", organization, otherProject, owner));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.tasks (organization_id, project_id, title, created_by, assignee_id) VALUES (?, ?, 'Bad assignee', ?, ?)", organization, project, owner, otherOwner));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("INSERT INTO projectflow.tasks (organization_id, project_id, title, created_by, status) VALUES (?, ?, 'Bad status', ?, 'ACTIVE')", organization, project, owner));
    }
    @Test void deletingProjectCascadesTasks() throws Exception {
        assigned(); jdbc.update("DELETE FROM projectflow.projects WHERE id = ?", project);
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks", Integer.class));
    }
}
