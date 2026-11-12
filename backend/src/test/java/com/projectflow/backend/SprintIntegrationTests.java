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
class SprintIntegrationTests {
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
    @Autowired com.projectflow.backend.sprint.SprintService sprints;
    @Autowired com.projectflow.backend.task.TaskService taskService;
    @Autowired com.projectflow.backend.collaboration.CollaborationService collaboration;
    private UUID sprint(UUID org,UUID proj,UUID actor,String name) {
        return sprints.create(org,proj,actor,name,"A meaningful goal",java.time.LocalDate.of(2027,1,1),java.time.LocalDate.of(2027,1,14)).id();
    }
    private UUID sprint(String name) { return sprint(organization,project,owner,name); }
    private String sprintPath(UUID id) { return base()+"/"+project+"/sprints"+(id==null?"":"/"+id); }
    private String planning(UUID task) { return tasks()+"/"+task+"/planning"; }
    private com.projectflow.backend.task.Task plan(UUID task,UUID sprint,Integer points) {
        java.util.Map<String,Object> fields=new java.util.HashMap<>();fields.put("sprintId",sprint==null?null:sprint.toString());fields.put("storyPoints",points);
        return sprints.plan(organization,project,task,owner,com.projectflow.backend.sprint.SprintController.Planning.from(fields));
    }
    private UUID work(UUID sprint,Integer points,boolean done) throws Exception {
        UUID task=assigned();plan(task,sprint,points);
        if(done)taskService.update(organization,project,task,owner,com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("status","DONE")));
        return task;
    }
    @Test void plannedSprintCreationAndReadPermissionsAreScoped() throws Exception {
        mvc.perform(post(sprintPath(null)).with(as(admin)).contentType("application/json").content("{\"name\":\"  Sprint one  \",\"goal\":\"Outcome\",\"startDate\":\"2027-01-01\",\"endDate\":\"2027-01-14\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.name").value("Sprint one")).andExpect(jsonPath("$.status").value("PLANNED"))
                .andExpect(jsonPath("$.createdBy").value(admin.toString())).andExpect(jsonPath("$.progress.totalTasks").value(0));
        UUID id=jdbc.queryForObject("SELECT id FROM projectflow.sprints",UUID.class);
        mvc.perform(get(sprintPath(id)).with(as(member))).andExpect(status().isOk());
        mvc.perform(get(sprintPath(null)).with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1));
        assertEquals("CREATED",sprints.history(organization,project,id,member,com.projectflow.backend.pagination.CollectionRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),false)).items().getFirst().action());
    }
    @Test void invalidSprintFieldsDatesAndPrivilegeInjectionFailClosed() throws Exception {
        for(String body:new String[]{"{}","{\"name\":\" \",\"startDate\":\"2027-01-01\",\"endDate\":\"2027-01-14\"}","{\"name\":\"Bad dates\",\"startDate\":\"2027-02-30\",\"endDate\":\"2027-03-14\"}","{\"name\":\"Reverse\",\"startDate\":\"2027-02-01\",\"endDate\":\"2027-01-14\"}","{\"name\":\"Injected\",\"startDate\":\"2027-01-01\",\"endDate\":\"2027-01-14\",\"status\":\"ACTIVE\"}"})
            mvc.perform(post(sprintPath(null)).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        UUID id=sprint("Editable");
        mvc.perform(patch(sprintPath(id)).with(as(owner)).contentType("application/json").content("{\"goal\":null,\"name\":\" Updated \"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Updated")).andExpect(jsonPath("$.goal").isEmpty());
        for(String body:new String[]{"{}","{\"name\":null}","{\"startDate\":\"2027-02-01\"}","{\"goal\":\""+"x".repeat(2001)+"\"}","{\"createdBy\":\""+member+"\"}","{\"startDate\":\"0000-01-01\"}"})
            mvc.perform(patch(sprintPath(id)).with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        assertEquals("Updated",sprints.get(organization,project,id,owner).name());
    }
    @Test void lifecycleRejectsInvalidTransitionsAndLocksCompletedPlanning() throws Exception {
        UUID id=sprint("Lifecycle"),task=work(id,5,true);
        mvc.perform(post(sprintPath(id)+"/complete").with(as(owner)).contentType("application/json").content("{}")).andExpect(status().isConflict());
        mvc.perform(post(sprintPath(id)+"/start").with(as(owner))).andExpect(status().isOk()).andExpect(jsonPath("$.startedAt").exists());
        mvc.perform(post(sprintPath(id)+"/start").with(as(owner))).andExpect(status().isConflict());
        mvc.perform(patch(sprintPath(id)).with(as(owner)).contentType("application/json").content("{\"goal\":\"Late change\"}")).andExpect(status().isConflict());
        mvc.perform(post(sprintPath(id)+"/complete").with(as(owner)).contentType("application/json").content("{}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("COMPLETED")).andExpect(jsonPath("$.progress.completionPercentage").value(100.0));
        mvc.perform(post(sprintPath(id)+"/start").with(as(owner))).andExpect(status().isConflict());
        mvc.perform(post(sprintPath(id)+"/complete").with(as(owner)).contentType("application/json").content("{}")).andExpect(status().isConflict());
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"sprintId\":null}")).andExpect(status().isConflict());
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"storyPoints\":8}")).andExpect(status().isConflict());
        assertTrue(taskService.listPage(organization,project,owner,com.projectflow.backend.task.TaskListRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),true),true).items().stream().noneMatch(t->t.id().equals(task)));
        assertEquals("NONE",sprints.history(organization,project,id,owner,com.projectflow.backend.pagination.CollectionRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),false)).items().getLast().unfinishedAction());
    }
    @Test void oneActiveSprintConstraintAlsoHoldsForConcurrentStarts() throws Exception {
        UUID a=sprint("A"),b=sprint("B");var start=new java.util.concurrent.CountDownLatch(1);
        try(var executor=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first=executor.submit(()->{start.await();return mvc.perform(post(sprintPath(a)+"/start").with(as(owner))).andReturn().getResponse().getStatus();});
            var second=executor.submit(()->{start.await();return mvc.perform(post(sprintPath(b)+"/start").with(as(admin))).andReturn().getResponse().getStatus();});
            start.countDown();assertEquals(java.util.Set.of(200,409),java.util.Set.of(first.get(10,java.util.concurrent.TimeUnit.SECONDS),second.get(10,java.util.concurrent.TimeUnit.SECONDS)));
        }
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.sprints WHERE project_id=? AND status='ACTIVE'",Integer.class,project));
        UUID planned=jdbc.queryForObject("SELECT id FROM projectflow.sprints WHERE status='PLANNED'",UUID.class);
        assertThrows(DataIntegrityViolationException.class,()->jdbc.update("UPDATE projectflow.sprints SET status='ACTIVE',started_at=now() WHERE id=?",planned));
        UUID sibling=sprint(organization,siblingProject,owner,"Other project");sprints.start(organization,siblingProject,sibling,owner);
        assertEquals(2,jdbc.queryForObject("SELECT count(*) FROM projectflow.sprints WHERE status='ACTIVE'",Integer.class));
    }
    @Test void unfinishedCompletionRequiresAnExplicitValidChoice() throws Exception {
        UUID id=sprint("Choice");work(id,3,false);sprints.start(organization,project,id,owner);
        for(String body:new String[]{"{}","{\"unfinishedAction\":\"NONE\"}","{\"unfinishedAction\":\"SPRINT\"}","{\"unfinishedAction\":\"BACKLOG\",\"destinationSprintId\":\""+id+"\"}","{\"unfinishedAction\":\"AUTOMATIC\"}"})
            mvc.perform(post(sprintPath(id)+"/complete").with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        assertEquals("ACTIVE",sprints.get(organization,project,id,owner).status());assertEquals(1,sprints.get(organization,project,id,owner).progress().remainingTasks());
    }
    @Test void backlogCompletionPreservesStateDiscussionAndOriginalProgressSnapshot() throws Exception {
        UUID id=sprint("Original"),done=work(id,8,true),unfinished=work(id,5,false);
        var comment=collaboration.createComment(organization,project,unfinished,member,"Keep discussion",UUID.randomUUID());
        var before=taskService.get(organization,project,unfinished,owner);long notifications=collaboration.unread(organization,member).count();
        sprints.start(organization,project,id,owner);var completed=sprints.complete(organization,project,id,owner,"BACKLOG",null);
        assertEquals(2,completed.progress().totalTasks());assertEquals(1,completed.progress().completedTasks());assertEquals(50.0,completed.progress().completionPercentage());
        assertEquals(13,completed.progress().totalStoryPoints());assertEquals(8,completed.progress().completedStoryPoints());assertEquals(5,completed.progress().remainingStoryPoints());
        var after=taskService.get(organization,project,unfinished,owner);assertNull(after.sprintId());assertEquals(before.status(),after.status());assertEquals(before.assigneeId(),after.assigneeId());assertEquals(5,after.storyPoints());
        assertEquals(id,taskService.get(organization,project,done,owner).sprintId());assertEquals(comment.id(),collaboration.comments(organization,project,unfinished,owner,20,null).items().getFirst().id());assertEquals(notifications,collaboration.unread(organization,member).count());
        assertEquals("SPRINT_CHANGED",collaboration.activity(organization,project,unfinished,owner,20,null).items().getFirst().eventType());
        var event=sprints.history(organization,project,id,owner,com.projectflow.backend.pagination.CollectionRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),false)).items().getLast();assertEquals("BACKLOG",event.unfinishedAction());assertEquals(1,event.movedTasks());assertEquals(owner,event.actorId());
        taskService.update(organization,project,done,owner,com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("status","TODO")));
        assertEquals(completed.progress(),sprints.get(organization,project,id,owner).progress());
    }
    @Test void unfinishedTasksMoveOnlyToSameProjectPlannedDestination() throws Exception {
        UUID source=sprint("Source"),destination=sprint("Destination"),task=work(source,13,false);
        sprints.start(organization,project,source,owner);sprints.complete(organization,project,source,owner,"SPRINT",destination);
        assertEquals(destination,taskService.get(organization,project,task,owner).sprintId());assertEquals(13,taskService.get(organization,project,task,owner).storyPoints());
        assertEquals(1,sprints.get(organization,project,source,owner).progress().remainingTasks());assertEquals(1,sprints.get(organization,project,destination,owner).progress().totalTasks());
        assertEquals(destination,sprints.history(organization,project,source,owner,com.projectflow.backend.pagination.CollectionRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),false)).items().getLast().destinationSprintId());
    }
    @Test void invalidDestinationsCannotPartiallyCompleteOrMoveWork() throws Exception {
        UUID completed=sprint("Completed");sprints.start(organization,project,completed,owner);sprints.complete(organization,project,completed,owner,null,null);
        UUID source=sprint("Active"),task=work(source,2,false),foreign=sprint(otherOrganization,otherProject,otherOwner,"Foreign"),sibling=sprint(organization,siblingProject,owner,"Sibling");
        sprints.start(organization,project,source,owner);
        for(UUID destination:new UUID[]{source,completed,foreign,sibling,UUID.randomUUID()}){
            mvc.perform(post(sprintPath(source)+"/complete").with(as(owner)).contentType("application/json").content("{\"unfinishedAction\":\"SPRINT\",\"destinationSprintId\":\""+destination+"\"}"))
                    .andExpect(destination.equals(source)||destination.equals(completed)?status().isConflict():status().isNotFound());
            assertEquals(source,taskService.get(organization,project,task,owner).sprintId());assertEquals("ACTIVE",sprints.get(organization,project,source,owner).status());
        }
    }
    @Test void assignmentEstimationPartialUpdatesAndNoOpAuditAreCorrect() throws Exception {
        UUID task=assigned(),id=sprint("Plan");
        assertNull(taskService.get(organization,project,task,owner).sprintId());assertNull(taskService.get(organization,project,task,owner).storyPoints());
        assertEquals(1,taskService.listPage(organization,project,member,com.projectflow.backend.task.TaskListRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),true),true).items().size());
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"sprintId\":\""+id+"\",\"storyPoints\":5}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.storyPoints").value(5));
        mvc.perform(patch(planning(task)).with(as(admin)).contentType("application/json").content("{\"storyPoints\":8}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sprintId").value(id.toString()));
        var audit=collaboration.activity(organization,project,task,owner,20,null).items();
        assertEquals(id.toString(),audit.stream().filter(e->e.eventType().equals("SPRINT_CHANGED")).findFirst().orElseThrow().afterValue());
        assertEquals("8",audit.stream().filter(e->e.eventType().equals("ESTIMATE_CHANGED")).findFirst().orElseThrow().afterValue());
        int count=jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class);
        plan(task,id,8);assertEquals(count,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class));
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"sprintId\":null,\"storyPoints\":null}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sprintId").isEmpty()).andExpect(jsonPath("$.storyPoints").isEmpty());
        assertEquals(1,taskService.listPage(organization,project,owner,com.projectflow.backend.task.TaskListRequest.parse(new org.springframework.util.LinkedMultiValueMap<>(),true),true).items().size());
        for(String points:new String[]{"0","4","22","-1","2.5","\"5\""}) mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"storyPoints\":"+points+"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"sprintId\":\"bad\"}")).andExpect(status().isBadRequest());
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"storyPoints\":5,\"actorId\":\""+member+"\"}")).andExpect(status().isBadRequest());
    }
    @Test void completedSprintAndScopeForeignKeysRejectIllegalAssignments() throws Exception {
        UUID task=assigned(),id=sprint("Finished"),other=sprint(otherOrganization,otherProject,otherOwner,"Foreign"),sibling=sprint(organization,siblingProject,owner,"Sibling");
        sprints.start(organization,project,id,owner);sprints.complete(organization,project,id,owner,null,null);
        mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"sprintId\":\""+id+"\"}")).andExpect(status().isConflict());
        for(UUID destination:new UUID[]{other,sibling}){
            mvc.perform(patch(planning(task)).with(as(owner)).contentType("application/json").content("{\"sprintId\":\""+destination+"\"}")).andExpect(status().isNotFound());
            assertThrows(DataIntegrityViolationException.class,()->jdbc.update("UPDATE projectflow.tasks SET sprint_id=? WHERE id=?",destination,task));
        }
        assertThrows(DataIntegrityViolationException.class,()->jdbc.update("UPDATE projectflow.tasks SET story_points=4 WHERE id=?",task));
    }
    @Test void managerOnlyWritesRetainAssignedMemberStatusPermissions() throws Exception {
        UUID id=sprint("Permissions"),task=assigned();
        mvc.perform(post(sprintPath(null)).with(as(member)).contentType("application/json").content("{\"name\":\"Denied\",\"startDate\":\"2027-01-01\",\"endDate\":\"2027-01-14\"}")).andExpect(status().isForbidden());
        mvc.perform(patch(sprintPath(id)).with(as(member)).contentType("application/json").content("{\"name\":\"Denied\"}")).andExpect(status().isForbidden());
        mvc.perform(post(sprintPath(id)+"/start").with(as(member))).andExpect(status().isForbidden());
        mvc.perform(post(sprintPath(id)+"/complete").with(as(member)).contentType("application/json").content("{}")).andExpect(status().isForbidden());
        mvc.perform(patch(planning(task)).with(as(member)).contentType("application/json").content("{\"storyPoints\":5}")).andExpect(status().isForbidden());
        mvc.perform(patch(tasks()+"/"+task).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isOk());
    }
    @Test void everyEndpointRequiresAuthenticationAndHidesOtherTenants() throws Exception {
        UUID id=sprint("Isolation"),task=assigned();
        for(String path:new String[]{sprintPath(null),sprintPath(id),sprintPath(id)+"/progress",sprintPath(id)+"/history",base()+"/"+project+"/backlog"}){
            mvc.perform(get(path)).andExpect(status().isUnauthorized());mvc.perform(get(path).with(as(outsider))).andExpect(status().isNotFound());
        }
        mvc.perform(post(sprintPath(id)+"/start")).andExpect(status().isUnauthorized());
        mvc.perform(post(sprintPath(id)+"/complete").contentType("application/json").content("{}")).andExpect(status().isUnauthorized());
        mvc.perform(patch(planning(task)).contentType("application/json").content("{\"storyPoints\":5}")).andExpect(status().isUnauthorized());
        mvc.perform(post(sprintPath(id)+"/start").with(as(outsider))).andExpect(status().isNotFound());
        membership(otherOrganization,owner,"ADMIN");
        String wrong=base(otherOrganization)+"/"+otherProject+"/sprints/"+id;
        mvc.perform(get(wrong).with(as(owner))).andExpect(status().isNotFound());mvc.perform(post(wrong+"/start").with(as(owner))).andExpect(status().isNotFound());
    }
    @Test void progressCountsUnestimatedWorkAndEmptySprints() throws Exception {
        UUID id=sprint("Metrics");assertEquals(0.0,sprints.get(organization,project,id,member).progress().completionPercentage());
        work(id,3,true);work(id,null,false);work(id,5,false);
        var p=sprints.get(organization,project,id,member).progress();assertEquals(3,p.totalTasks());assertEquals(1,p.completedTasks());assertEquals(2,p.remainingTasks());assertEquals(8,p.totalStoryPoints());assertEquals(3,p.completedStoryPoints());assertEquals(33.33,p.completionPercentage());
        mvc.perform(get(sprintPath(id)+"/progress").with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.remainingStoryPoints").value(5));
    }
    @Test void historyFailureRollsBackCompletionTransfersSnapshotAndTaskActivity() throws Exception {
        UUID id=sprint("Atomic"),task=work(id,5,false);sprints.start(organization,project,id,owner);int events=jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class);
        jdbc.execute("CREATE OR REPLACE FUNCTION projectflow.fail_sprint_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$");
        jdbc.execute("CREATE TRIGGER reject_sprint_history BEFORE INSERT ON projectflow.sprint_history FOR EACH ROW EXECUTE FUNCTION projectflow.fail_sprint_history()");
        try {
            assertThrows(RuntimeException.class,()->sprints.complete(organization,project,id,owner,"BACKLOG",null));
            assertEquals("ACTIVE",sprints.get(organization,project,id,owner).status());assertEquals(id,taskService.get(organization,project,task,owner).sprintId());
            assertNull(jdbc.queryForObject("SELECT snapshot_total_tasks FROM projectflow.sprints WHERE id=?",Long.class,id));assertEquals(events,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class));
            assertThrows(RuntimeException.class,()->sprint("No partial creation"));assertEquals(1,sprints.list(organization,project,owner,com.projectflow.backend.sprint.SprintListRequest.parse(new org.springframework.util.LinkedMultiValueMap<>())).items().size());
        } finally { jdbc.execute("DROP TRIGGER reject_sprint_history ON projectflow.sprint_history"); }
    }
    @Test void projectDeletionCascadesSprintHistoryAndAssociatedTasks() throws Exception {
        UUID id=sprint("Source"),destination=sprint("Destination");work(id,5,false);work(id,3,true);sprints.start(organization,project,id,owner);sprints.complete(organization,project,id,owner,"SPRINT",destination);
        jdbc.update("DELETE FROM projectflow.projects WHERE id=?",project);
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.sprints",Integer.class));assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.sprint_history",Integer.class));assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.tasks",Integer.class));
    }
}
