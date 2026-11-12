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
class TaskPaginationIntegrationTests {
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
    private final tools.jackson.databind.ObjectMapper mapper=new tools.jackson.databind.ObjectMapper();
    private void seed(int count) {
        jdbc.update("INSERT INTO projectflow.tasks(organization_id,project_id,title,created_by,created_at) SELECT ?,?,'Task '||n,?,TIMESTAMPTZ '2026-11-12 00:00:00.123456+00' FROM generate_series(1,?) n",organization,project,owner,count);
    }
    private tools.jackson.databind.JsonNode page(String path) throws Exception {
        return mapper.readTree(mvc.perform(get(path).with(as(member))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }
    @Test void boundedStableTraversalKeepsGlobalCountsAndMicrosecondTieBreakers() throws Exception {
        seed(51);var seen=new java.util.ArrayList<String>();String cursor=null;
        for(int index=0;index<3;index++) {
            var result=page(tasks()+"?limit=20"+(cursor==null?"":"&cursor="+cursor));
            assertEquals(index==2?11:20,result.get("items").size());
            assertEquals(51,result.get("counts").get("BACKLOG").asInt());
            result.get("items").forEach(row->seen.add(row.get("id").asText()));
            cursor=result.get("nextCursor").isNull()?null:result.get("nextCursor").asText();
            assertEquals(index==2,cursor==null);
        }
        assertEquals(51,new java.util.HashSet<>(seen).size());
        assertEquals(jdbc.query("SELECT id::text FROM projectflow.tasks WHERE project_id=? ORDER BY created_at,id",(r,n)->r.getString(1),project),seen);
        assertEquals(20,page(tasks()).get("items").size());
        assertEquals(50,page(tasks()+"?limit=50").get("items").size());
        assertEquals(51,jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks WHERE project_id=?",Integer.class,project));
        mvc.perform(get(tasks()+"/"+seen.getLast()).with(as(member))).andExpect(status().isOk());
    }
    @Test void emptyAndTerminalPagesHaveNoContinuation() throws Exception {
        assertEquals(0,page(tasks()).get("items").size());assertTrue(page(tasks()).get("nextCursor").isNull());
        seed(20);assertTrue(page(tasks()).get("nextCursor").isNull());
    }
    private UUID planned() {
        return jdbc.queryForObject("INSERT INTO projectflow.sprints(organization_id,project_id,name,start_date,end_date) VALUES (?,?,'Sprint',CURRENT_DATE,CURRENT_DATE) RETURNING id",UUID.class,organization,project);
    }
    @Test void backlogAndStatusAreFilteredBeforeThePageAndHaveScopedTotals() throws Exception {
        seed(51);UUID sprint=planned();
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=? WHERE project_id=?",sprint,project);
        UUID first=create(owner,"{\"title\":\"Unscheduled\",\"status\":\"TODO\"}");
        create(owner,"{\"title\":\"Other status\"}");
        var backlog=page(base()+"/"+project+"/backlog?limit=1&status=TODO");
        assertEquals(first.toString(),backlog.get("items").get(0).get("id").asText());
        assertEquals(1,backlog.get("counts").get("TODO").asInt());assertEquals(0,backlog.get("counts").get("BACKLOG").asInt());
        assertTrue(backlog.get("nextCursor").isNull());
        assertEquals(2,page(tasks()+"?sprint=backlog").get("items").size());
        var scheduled=page(tasks()+"?sprint="+sprint);assertEquals(20,scheduled.get("items").size());
        assertEquals(51,scheduled.get("counts").get("BACKLOG").asInt());
    }
    @Test void cursorsRejectDifferentTenantProjectFilterResourceAndActiveSprint() throws Exception {
        seed(21);String cursor=page(tasks()).get("nextCursor").asText();
        for(String path:new String[]{tasks(organization,siblingProject)+"?cursor="+cursor,tasks()+"?status=TODO&cursor="+cursor,tasks()+"?sprint=backlog&cursor="+cursor,base()+"/"+project+"/backlog?cursor="+cursor})
            mvc.perform(get(path).with(as(member))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_CURSOR"));
        membership(otherOrganization,member,"MEMBER");
        mvc.perform(get(tasks(otherOrganization,otherProject)+"?cursor="+cursor).with(as(member))).andExpect(status().isBadRequest());
        UUID sprint=planned();jdbc.update("UPDATE projectflow.sprints SET status='ACTIVE',started_at=now() WHERE id=?",sprint);
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=? WHERE project_id=?",sprint,project);
        var active=page(tasks()+"?sprint=active");assertEquals(sprint.toString(),active.get("appliedSprintId").asText());
        String activeCursor=active.get("nextCursor").asText();
        mvc.perform(get(tasks()+"?sprint="+sprint+"&cursor="+activeCursor).with(as(member))).andExpect(status().isBadRequest());
        jdbc.update("UPDATE projectflow.sprints SET status='COMPLETED',completed_at=now(),snapshot_total_tasks=21,snapshot_completed_tasks=0,snapshot_total_points=0,snapshot_completed_points=0 WHERE id=?",sprint);
        assertTrue(page(tasks()+"?sprint=active").get("items").isEmpty());
        mvc.perform(get(tasks()+"?sprint=active&cursor="+activeCursor).with(as(member))).andExpect(status().isBadRequest());
    }
    @Test void directBackendValidationAndAuthorizationRemainStrict() throws Exception {
        seed(21);String cursor=page(tasks()).get("nextCursor").asText();
        for(String query:new String[]{"limit=0","limit=51","limit=-1","limit=01","limit=1.5","limit=1&limit=2","sort=title","status=bad","sprint=bad","cursor=","cursor=broken","cursor="+"a".repeat(1025)})
            mvc.perform(get(tasks()+"?"+query).with(as(member))).andExpect(status().isBadRequest());
        mvc.perform(get(base()+"/"+project+"/backlog?sprint=all").with(as(member))).andExpect(status().isBadRequest());
        for(String path:new String[]{tasks(),base()+"/"+project+"/backlog"}) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            mvc.perform(get(path).with(as(outsider))).andExpect(status().isNotFound());
        }
        mvc.perform(get(tasks()+"?sprint="+UUID.randomUUID()).with(as(member))).andExpect(status().isNotFound());
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member);
        mvc.perform(get(tasks()+"?cursor="+cursor).with(as(member))).andExpect(status().isNotFound());
    }
    @Autowired com.projectflow.backend.sprint.SprintService sprintService;
    @Autowired com.projectflow.backend.team.TeamService teamService;
    @Test void bulkCompletionAndMembershipCleanupStillProcessBeyondFiftyTasks() {
        seed(51);UUID sprint=planned();
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=?,assignee_id=? WHERE project_id=?",sprint,member,project);
        sprintService.start(organization,project,sprint,owner);
        var completed=sprintService.complete(organization,project,sprint,owner,"BACKLOG",null);
        assertEquals(51,completed.progress().totalTasks());
        assertEquals(51,jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks WHERE project_id=? AND sprint_id IS NULL",Integer.class,project));
        teamService.remove(organization,member,owner);
        assertEquals(51,jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks WHERE project_id=? AND assignee_id IS NULL",Integer.class,project));
    }
}
