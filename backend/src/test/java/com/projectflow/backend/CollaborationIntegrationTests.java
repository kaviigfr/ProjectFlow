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
class CollaborationIntegrationTests {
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
    @Autowired com.projectflow.backend.collaboration.CollaborationService collaboration;
    @Autowired com.projectflow.backend.task.TaskService taskService;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    private String discussion(UUID task) { return tasks()+"/"+task; }
    private UUID comment(UUID task, UUID author, String body) { return collaboration.createComment(organization,project,task,author,body,UUID.randomUUID()).id(); }
    @Test void activityTracksOnlyRealChangesAndNeverCopiesSensitiveBodies() throws Exception {
        UUID task=assigned();
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity WHERE task_id=?",Integer.class,task));
        mvc.perform(patch(discussion(task)).with(as(owner)).contentType("application/json").content("{\"status\":\"TODO\",\"priority\":\"HIGH\",\"description\":\"secret description\",\"title\":\"New title\",\"dueDate\":\"2027-05-01\"}"))
                .andExpect(status().isOk());
        var events=collaboration.activity(organization,project,task,member,50,null).items();
        assertEquals(6,events.size());
        assertEquals(3,events.stream().filter(e->e.eventType().equals("TASK_EDITED")).count());
        var status=events.stream().filter(e->e.eventType().equals("STATUS_CHANGED")).findFirst().orElseThrow();
        assertEquals("BACKLOG",status.beforeValue()); assertEquals("TODO",status.afterValue()); assertEquals(owner,status.actorId());
        assertFalse(jdbc.queryForList("SELECT * FROM projectflow.task_activity").toString().contains("secret description"));
        mvc.perform(patch(discussion(task)).with(as(owner)).contentType("application/json").content("{\"status\":\"TODO\",\"priority\":\"HIGH\"}")).andExpect(status().isOk());
        assertEquals(6,collaboration.activity(organization,project,task,member,50,null).items().size());
    }
    @Test void assignmentNotificationsExcludeActorAndDeduplicateRepeatedWrites() throws Exception {
        UUID task=assigned();
        assertEquals(1,collaboration.unread(organization,member).count());
        assertEquals(0,collaboration.unread(organization,owner).count());
        mvc.perform(patch(discussion(task)).with(as(owner)).contentType("application/json").content("{\"assigneeId\":\""+member+"\"}")).andExpect(status().isOk());
        assertEquals(1,collaboration.unread(organization,member).count());
        mvc.perform(patch(discussion(task)).with(as(owner)).contentType("application/json").content("{\"assigneeId\":\""+owner+"\"}")).andExpect(status().isOk());
        assertEquals(0,collaboration.unread(organization,owner).count());
        assertEquals("ASSIGNEE_CHANGED",collaboration.activity(organization,project,task,owner,20,null).items().getFirst().eventType());
    }
    @Test void allRolesCanCommentButOnlyAuthorCanEditOrDeleteEvenForOwners() throws Exception {
        UUID task=assigned(), id=comment(task,member,"Original text");
        for(UUID actor:new UUID[]{owner,admin}) {
            mvc.perform(patch(discussion(task)+"/comments/"+id).with(as(actor)).contentType("application/json").content("{\"body\":\"Hijack\",\"version\":1}"))
                    .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("COMMENT_AUTHOR_REQUIRED"));
            mvc.perform(delete(discussion(task)+"/comments/"+id+"?version=1").with(as(actor))).andExpect(status().isForbidden());
        }
        mvc.perform(patch(discussion(task)+"/comments/"+id).with(as(member)).contentType("application/json").content("{\"body\":\"Edited text\",\"version\":1}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(2));
        mvc.perform(patch(discussion(task)+"/comments/"+id).with(as(member)).contentType("application/json").content("{\"body\":\"Stale overwrite\",\"version\":1}"))
                .andExpect(status().isConflict());
        mvc.perform(delete(discussion(task)+"/comments/"+id+"?version=1").with(as(member))).andExpect(status().isConflict());
        mvc.perform(delete(discussion(task)+"/comments/"+id+"?version=2").with(as(member))).andExpect(status().isNoContent());
        mvc.perform(delete(discussion(task)+"/comments/"+id+"?version=2").with(as(member))).andExpect(status().isNoContent());
        var tombstone=collaboration.comments(organization,project,task,owner,20,null).items().getFirst();
        assertNull(tombstone.body()); assertNotNull(tombstone.deletedAt()); assertEquals(3,tombstone.version());
        mvc.perform(patch(discussion(task)+"/comments/"+id).with(as(member)).contentType("application/json").content("{\"body\":\"Restore\",\"version\":3}"))
                .andExpect(status().isGone());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity WHERE event_type='COMMENT_DELETED'",Integer.class));
    }
    @Test void mentionsResolveExactMembersExcludeSelfAndNeverDuplicateAcrossEdits() throws Exception {
        UUID task=assigned();
        UUID id=comment(task,owner,"Hi @["+member+"] @["+member+"] @["+owner+"]");
        assertEquals(2,collaboration.unread(organization,member).count()); // assignment + mention
        assertEquals(0,collaboration.unread(organization,owner).count());
        collaboration.editComment(organization,project,task,id,owner,"Changed @["+member+"] @["+admin+"]",1);
        assertEquals(2,collaboration.unread(organization,member).count()); assertEquals(1,collaboration.unread(organization,admin).count());
        collaboration.editComment(organization,project,task,id,owner,"No mentions",2);
        collaboration.editComment(organization,project,task,id,owner,"Again @["+member+"]",3);
        assertEquals(2,collaboration.unread(organization,member).count());
        collaboration.deleteComment(organization,project,task,id,owner,4);
        assertEquals(1,collaboration.unread(organization,member).count()); assertEquals(0,collaboration.unread(organization,admin).count());
    }
    @Test void outsiderMentionsRejectAtomicallyAndDisplayNamesAloneDoNotNotify() throws Exception {
        UUID task=assigned();
        mvc.perform(post(discussion(task)+"/comments").with(as(owner)).contentType("application/json").content("{\"body\":\"Invalid @["+otherOwner+"]\",\"requestId\":\""+UUID.randomUUID()+"\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_MENTION"));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_comments",Integer.class));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class));
        comment(task,owner,"Hello @Member"); assertEquals(1,collaboration.unread(organization,member).count());
    }
    @Test void requestKeysAreIdempotentUnicodeSafeAndSurviveEditsAndDeletion() throws Exception {
        UUID task=assigned(), request=UUID.randomUUID();
        var first=collaboration.createComment(organization,project,task,owner,"你好 @["+member+"]",request);
        var replay=collaboration.createComment(organization,project,task,owner,"你好 @["+member+"]",request);
        assertEquals(first.id(),replay.id());
        assertThrows(com.projectflow.backend.api.ApiException.class,()->collaboration.createComment(organization,project,task,owner,"世界 @["+member+"]",request));
        collaboration.editComment(organization,project,task,first.id(),owner,"Updated",1);
        assertEquals(2,collaboration.createComment(organization,project,task,owner,"你好 @["+member+"]",request).version());
        collaboration.deleteComment(organization,project,task,first.id(),owner,2);
        assertNull(collaboration.createComment(organization,project,task,owner,"你好 @["+member+"]",request).body());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_comments",Integer.class));
        assertEquals(3,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity WHERE comment_id=?",Integer.class,first.id()));
    }
    @Test void concurrentCommentRetriesCreateOneSourceEventAndNotification() throws Exception {
        UUID task=assigned(), request=UUID.randomUUID();
        var start=new java.util.concurrent.CountDownLatch(1);
        try(var executor=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<UUID> create=()->{start.await();return collaboration.createComment(organization,project,task,owner,"@["+member+"]",request).id();};
            var a=executor.submit(create);var b=executor.submit(create);start.countDown();
            assertEquals(a.get(10,java.util.concurrent.TimeUnit.SECONDS),b.get(10,java.util.concurrent.TimeUnit.SECONDS));
        }
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_comments",Integer.class));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications WHERE kind='MENTION'",Integer.class));
    }
    @Test void membershipAndObjectScopeProtectEveryReadAndCommentWrite() throws Exception {
        UUID task=assigned(), id=comment(task,owner,"Text");
        for(UUID actor:new UUID[]{outsider,otherOwner}) {
            for(String path:new String[]{discussion(task)+"/activity",discussion(task)+"/comments","/api/v1/organizations/"+organization+"/notifications","/api/v1/organizations/"+organization+"/notifications/unread-count"})
                mvc.perform(get(path).with(as(actor))).andExpect(status().isNotFound());
            mvc.perform(post(discussion(task)+"/comments").with(as(actor)).contentType("application/json").content("{\"body\":\"Text\",\"requestId\":\""+UUID.randomUUID()+"\"}"))
                    .andExpect(status().isNotFound());
        }
        membership(otherOrganization,owner,"OWNER");
        String wrong=tasks(otherOrganization,otherProject)+"/"+task;
        mvc.perform(get(wrong+"/comments").with(as(owner))).andExpect(status().isNotFound());
        mvc.perform(get(wrong+"/activity").with(as(owner))).andExpect(status().isNotFound());
        mvc.perform(patch(wrong+"/comments/"+id).with(as(owner)).contentType("application/json").content("{\"body\":\"Wrong\",\"version\":1}"))
                .andExpect(status().isNotFound());
        mvc.perform(delete(wrong+"/comments/"+id+"?version=1").with(as(owner))).andExpect(status().isNotFound());
    }
    @Test void notificationsArePrivateAndReadIsIdempotent() throws Exception {
        assigned();
        var notification=collaboration.notifications(organization,member,20,null).items().getFirst();
        assertEquals(project,notification.projectId());
        String path="/api/v1/organizations/"+organization+"/notifications/"+notification.id()+"/read";
        mvc.perform(patch(path).with(as(owner))).andExpect(status().isNotFound());
        assertEquals(1,collaboration.unread(organization,member).count());
        mvc.perform(patch(path).with(as(member))).andExpect(status().isNoContent());
        var at=collaboration.notifications(organization,member,20,null).items().getFirst().readAt();
        mvc.perform(patch(path).with(as(member))).andExpect(status().isNoContent());
        assertEquals(at,collaboration.notifications(organization,member,20,null).items().getFirst().readAt());
        assertEquals(0,collaboration.unread(organization,member).count());
        assertTrue(collaboration.notifications(organization,owner,20,null).items().isEmpty());
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member);
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications",Integer.class));
        mvc.perform(get("/api/v1/organizations/"+organization+"/notifications").with(as(member))).andExpect(status().isNotFound());
    }
    @Test void paginationUsesStableTimeAndIdOrderingForEveryResource() throws Exception {
        UUID task=assigned();
        for(int i=0;i<5;i++)comment(task,owner,"Comment "+i+" @["+member+"]");
        // Equal timestamps exercise the UUID tie breaker.
        jdbc.update("UPDATE projectflow.task_comments SET created_at='2026-01-01T00:00:00Z'");
        var first=collaboration.comments(organization,project,task,owner,2,null);
        var second=collaboration.comments(organization,project,task,owner,2,first.nextCursor());
        var third=collaboration.comments(organization,project,task,owner,2,second.nextCursor());
        java.util.Set<UUID> ids=new java.util.HashSet<>();
        for(var page:java.util.List.of(first,second,third))for(var c:page.items())assertTrue(ids.add(c.id()));
        assertEquals(5,ids.size());assertNull(third.nextCursor());
        var activity=collaboration.activity(organization,project,task,member,2,null); assertNotNull(activity.nextCursor());
        assertFalse(collaboration.activity(organization,project,task,member,2,activity.nextCursor()).items().stream().anyMatch(e->e.id().equals(activity.items().getFirst().id())));
        var notifications=collaboration.notifications(organization,member,2,null);assertNotNull(notifications.nextCursor());
        assertEquals(2,collaboration.notifications(organization,member,2,notifications.nextCursor()).items().size());
    }
    @Test void invalidInputsAndAuthenticationAreRejected() throws Exception {
        UUID task=assigned(), comment=comment(task,owner,"Text");
        for(String path:new String[]{discussion(task)+"/comments",discussion(task)+"/activity","/api/v1/organizations/"+organization+"/notifications","/api/v1/organizations/"+organization+"/notifications/unread-count"})
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(post(discussion(task)+"/comments").contentType("application/json").content("{}")).andExpect(status().isUnauthorized());
        mvc.perform(patch(discussion(task)+"/comments/"+comment).contentType("application/json").content("{}")).andExpect(status().isUnauthorized());
        mvc.perform(delete(discussion(task)+"/comments/"+comment+"?version=1")).andExpect(status().isUnauthorized());
        mvc.perform(patch("/api/v1/organizations/"+organization+"/notifications/"+UUID.randomUUID()+"/read")).andExpect(status().isUnauthorized());
        for(String body:new String[]{"{}","{\"body\":\" \"}","{\"body\":\""+"a".repeat(5001)+"\",\"requestId\":\""+UUID.randomUUID()+"\"}","{\"body\":\"Text\",\"requestId\":\""+UUID.randomUUID()+"\",\"actorId\":\""+owner+"\"}"})
            mvc.perform(post(discussion(task)+"/comments").with(as(owner)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        mvc.perform(get(discussion(task)+"/comments?limit=0").with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(get(discussion(task)+"/activity?before=bad").with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/organizations/"+organization+"/notifications?limit=51").with(as(member))).andExpect(status().isBadRequest());
    }
    @Test void transactionRollbackRemovesSourceHistoryAndNotificationsTogether() throws Exception {
        UUID task=assigned();
        var tx=new org.springframework.transaction.support.TransactionTemplate(transactions);
        tx.executeWithoutResult(status->{
            taskService.update(organization,project,task,owner,com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("status","DONE")));
            collaboration.createComment(organization,project,task,owner,"secret @["+admin+"]",UUID.randomUUID());
            status.setRollbackOnly();
        });
        assertEquals("BACKLOG",jdbc.queryForObject("SELECT status FROM projectflow.tasks WHERE id=?",String.class,task));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_comments",Integer.class));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class));
        assertEquals(0,collaboration.unread(organization,admin).count());
    }
    @Test void sourceInsertionFailuresRollBackTaskAndCommentMutations() throws Exception {
        UUID task=assigned(), id=comment(task,owner,"Original");
        jdbc.execute("CREATE OR REPLACE FUNCTION projectflow.fail_activity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$");
        jdbc.execute("CREATE TRIGGER reject_activity BEFORE INSERT ON projectflow.task_activity FOR EACH ROW EXECUTE FUNCTION projectflow.fail_activity()");
        try {
            assertThrows(RuntimeException.class,()->taskService.update(organization,project,task,owner,com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("priority","URGENT"))));
            assertThrows(RuntimeException.class,()->collaboration.editComment(organization,project,task,id,owner,"Changed @["+admin+"]",1));
            assertEquals("MEDIUM",jdbc.queryForObject("SELECT priority FROM projectflow.tasks WHERE id=?",String.class,task));
            assertEquals("Original",collaboration.comments(organization,project,task,owner,20,null).items().getFirst().body());
            assertEquals(0,collaboration.unread(organization,admin).count());
        } finally { jdbc.execute("DROP TRIGGER reject_activity ON projectflow.task_activity"); }
    }
    @Test void projectDeletionCascadesDiscussionHistoryAndNotifications() throws Exception {
        UUID task=assigned();comment(task,owner,"@["+member+"]");
        jdbc.update("DELETE FROM projectflow.projects WHERE id=?",project);
        for(String table:new String[]{"task_comments","task_activity","comment_mentions","notifications"})assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow."+table,Integer.class));
    }
    @Autowired com.projectflow.backend.team.TeamService team;
    @Test void memberRemovalRecordsAutomaticUnassignmentAndPreservesDiscussion() throws Exception {
        UUID task=assigned();comment(task,member,"Retain discussion");
        team.remove(organization,member,owner);
        var activity=collaboration.activity(organization,project,task,owner,20,null).items().getFirst();
        assertEquals("ASSIGNEE_CHANGED",activity.eventType());assertEquals(member.toString(),activity.beforeValue());assertNull(activity.afterValue());assertEquals(owner,activity.actorId());
        assertEquals("Retain discussion",collaboration.comments(organization,project,task,owner,20,null).items().getFirst().body());
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications",Integer.class));
    }
    @Test void notificationInsertionFailureRollsBackAssignmentAndCommentSources() throws Exception {
        UUID task=create(owner,"{\"title\":\"Unassigned\"}");
        jdbc.execute("CREATE OR REPLACE FUNCTION projectflow.fail_notification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$");
        jdbc.execute("CREATE TRIGGER reject_notification BEFORE INSERT ON projectflow.notifications FOR EACH ROW EXECUTE FUNCTION projectflow.fail_notification()");
        try {
            assertThrows(RuntimeException.class,()->taskService.update(organization,project,task,owner,com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("assigneeId",member.toString()))));
            assertNull(jdbc.queryForObject("SELECT assignee_id FROM projectflow.tasks WHERE id=?",UUID.class,task));
            assertThrows(RuntimeException.class,()->collaboration.createComment(organization,project,task,owner,"@["+admin+"]",UUID.randomUUID()));
            assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_comments",Integer.class));
            assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity",Integer.class));
        } finally { jdbc.execute("DROP TRIGGER reject_notification ON projectflow.notifications"); }
    }

}
