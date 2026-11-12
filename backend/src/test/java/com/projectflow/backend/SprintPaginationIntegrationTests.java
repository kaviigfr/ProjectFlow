package com.projectflow.backend;

import java.sql.DriverManager;
import java.util.UUID;
import java.util.Map;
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
class SprintPaginationIntegrationTests {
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
    @Autowired com.projectflow.backend.sprint.SprintService service;
    @Autowired com.projectflow.backend.task.TaskService taskService;
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean com.projectflow.backend.task.TaskRepository repository;
    private String listing() { return base()+"/"+project+"/sprints"; }
    private void seedSprints(int count) {
        jdbc.update("INSERT INTO projectflow.sprints(organization_id,project_id,name,start_date,end_date,created_by,created_at) SELECT ?,?,'Sprint '||n,CURRENT_DATE,CURRENT_DATE,?,TIMESTAMPTZ '2026-11-12 00:00:00.123456+00' FROM generate_series(1,?) n",organization,project,owner,count);
    }
    private UUID lastSprint() { return jdbc.queryForObject("SELECT id FROM projectflow.sprints WHERE project_id=? ORDER BY created_at DESC,id DESC LIMIT 1",UUID.class,project); }
    @Test void metadataTraversalHasDefaultMaximumTerminalBoundsAndStableTies() throws Exception {
        assertTrue(page(listing()).get("items").isEmpty());
        seedSprints(51);var seen=new java.util.ArrayList<String>();String cursor=null;
        for(int i=0;i<3;i++) {
            var result=page(listing()+(cursor==null?"":"?cursor="+cursor));
            assertEquals(i==2?11:20,result.get("items").size());result.get("items").forEach(row->seen.add(row.get("id").asText()));
            cursor=result.get("nextCursor").isNull()?null:result.get("nextCursor").asText();assertEquals(i==2,cursor==null);
        }
        assertEquals(51,new java.util.HashSet<>(seen).size());
        assertEquals(jdbc.query("SELECT id::text FROM projectflow.sprints WHERE project_id=? ORDER BY created_at,id",(r,n)->r.getString(1),project),seen);
        assertEquals(50,page(listing()+"?limit=50").get("items").size());
        mvc.perform(get(listing()+"/"+seen.getLast()).with(as(member))).andExpect(status().isOk());
    }
    @Test void activeMetadataIsProjectWideAndFiltersApplyBeforeLimit() throws Exception {
        seedSprints(51);UUID active=lastSprint();service.start(organization,project,active,owner);
        var first=page(listing());assertEquals(active.toString(),first.get("activeSprintId").asText());
        first.get("items").forEach(row->assertNotEquals(active.toString(),row.get("id").asText()));
        var filtered=page(listing()+"?status=ACTIVE&limit=1");assertEquals(1,filtered.get("items").size());
        assertEquals(active.toString(),filtered.get("items").get(0).get("id").asText());assertTrue(filtered.get("nextCursor").isNull());
        var planned=page(listing()+"?status=PLANNED");assertEquals(active.toString(),planned.get("activeSprintId").asText());
        var completed=page(listing()+"?status=COMPLETED");assertTrue(completed.get("items").isEmpty());assertEquals(active.toString(),completed.get("activeSprintId").asText());
    }
    @Test void normalizedFiltersMatchCursorsAndOtherContextsAreRejected() throws Exception {
        seedSprints(21);String cursor=page(listing()+"?status=PLANNED,ACTIVE").get("nextCursor").asText();
        assertEquals(1,page(listing()+"?status=ACTIVE,PLANNED&cursor="+cursor).get("items").size());
        for(String path:new String[]{listing()+"?status=PLANNED&cursor="+cursor,base()+"/"+siblingProject+"/sprints?status=ACTIVE,PLANNED&cursor="+cursor})
            mvc.perform(get(path).with(as(member))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_CURSOR"));
        membership(otherOrganization,member,"MEMBER");
        mvc.perform(get(base(otherOrganization)+"/"+otherProject+"/sprints?cursor="+cursor).with(as(member))).andExpect(status().isBadRequest());
        seed(21);String taskCursor=page(tasks()).get("nextCursor").asText();
        mvc.perform(get(listing()+"?cursor="+taskCursor).with(as(member))).andExpect(status().isBadRequest());
    }
    @Test void malformedQueriesAndUnauthorizedScopesFailClosed() throws Exception {
        for(String query:new String[]{"limit=0","limit=51","limit=01","limit=1&limit=2","status=","status=BAD","status=PLANNED,PLANNED","status=PLANNED&status=ACTIVE","status=PLANNED,","cursor=","cursor=broken","cursor="+"a".repeat(1025),"sort=name"})
            mvc.perform(get(listing()+"?"+query).with(as(member))).andExpect(status().isBadRequest());
        mvc.perform(get(listing())).andExpect(status().isUnauthorized());
        mvc.perform(get(listing()).with(as(outsider))).andExpect(status().isNotFound());
        mvc.perform(get(base()+"/"+otherProject+"/sprints").with(as(member))).andExpect(status().isNotFound());
        seedSprints(21);String cursor=page(listing()).get("nextCursor").asText();
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member);
        mvc.perform(get(listing()+"?cursor="+cursor).with(as(member))).andExpect(status().isNotFound());
    }
    private UUID populatedActive() {
        seedSprints(1);UUID id=lastSprint();seed(51);
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=?,story_points=3 WHERE project_id=?",id,project);
        jdbc.update("UPDATE projectflow.tasks SET status='DONE' WHERE id IN (SELECT id FROM projectflow.tasks WHERE project_id=? ORDER BY id LIMIT 25)",project);
        service.start(organization,project,id,owner);return id;
    }
    @Test void progressIncludesAllFiftyOneTasksAndCompletedSnapshotsRemainImmutable() throws Exception {
        UUID id=populatedActive();var result=page(listing()+"?limit=1").get("items").get(0).get("progress");
        assertEquals(51,result.get("totalTasks").asInt());assertEquals(25,result.get("completedTasks").asInt());assertEquals(153,result.get("totalStoryPoints").asInt());assertEquals(75,result.get("completedStoryPoints").asInt());
        service.complete(organization,project,id,owner,"BACKLOG",null);
        UUID done=jdbc.queryForObject("SELECT id FROM projectflow.tasks WHERE project_id=? AND status='DONE' LIMIT 1",UUID.class,project);
        taskService.update(organization,project,done,owner,com.projectflow.backend.task.TaskRequest.fromJson(Map.of("status","TODO")));
        var historical=page(listing()+"?status=COMPLETED").get("items").get(0).get("progress");assertEquals(result,historical);
        assertEquals(26,jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks WHERE project_id=? AND sprint_id IS NULL",Integer.class,project));
        mvc.perform(get(listing()+"/"+id+"/progress").with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.totalTasks").value(51));
    }
    @Test void concurrentCompletionCannotMixPageSnapshotsWithNewActiveMetadata() throws Exception {
        UUID id=populatedActive();var reached=new java.util.concurrent.CountDownLatch(1);var release=new java.util.concurrent.CountDownLatch(1);
        org.mockito.Mockito.doAnswer(invocation->{reached.countDown();if(!release.await(10,java.util.concurrent.TimeUnit.SECONDS))throw new IllegalStateException("Reader barrier timeout");return invocation.callRealMethod();}).when(repository).activeSprint(organization,project);
        try(var executor=java.util.concurrent.Executors.newSingleThreadExecutor()) {
            var read=executor.submit(()->page(listing()));
            try {
                assertTrue(reached.await(10,java.util.concurrent.TimeUnit.SECONDS));
                service.complete(organization,project,id,owner,"BACKLOG",null);
            } finally { release.countDown(); }
            var snapshot=read.get(10,java.util.concurrent.TimeUnit.SECONDS);
            assertEquals("ACTIVE",snapshot.get("items").get(0).get("status").asText());
            assertEquals(id.toString(),snapshot.get("activeSprintId").asText());
            assertEquals(51,snapshot.get("items").get(0).get("progress").get("totalTasks").asInt());
        } finally { release.countDown();org.mockito.Mockito.doCallRealMethod().when(repository).activeSprint(organization,project); }
        var latest=page(listing());assertTrue(latest.get("activeSprintId").isNull());assertEquals("COMPLETED",latest.get("items").get(0).get("status").asText());
    }
}
