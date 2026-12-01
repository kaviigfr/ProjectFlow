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
class CollectionPaginationIntegrationTests {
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
        return mapper.readTree(mvc.perform(get(path).with(as(owner))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }
    private String orgBase(){return "/api/v1/organizations/"+organization;}
    private UUID sprint() {
        return jdbc.queryForObject("INSERT INTO projectflow.sprints(organization_id,project_id,name,start_date,end_date,created_by) VALUES (?,?,'Sprint',CURRENT_DATE,CURRENT_DATE+14,?) RETURNING id",UUID.class,organization,project,owner);
    }
    private void invitation(int n) {
        jdbc.update("INSERT INTO projectflow.organization_invitations(organization_id,email,role,token_hash,created_by,expires_at,created_at) VALUES (?,?,'MEMBER',?,?,now()+interval '7 days',TIMESTAMPTZ '2026-11-12 00:00:00.123456+00')",organization,"invite"+n+"@example.test",com.projectflow.backend.team.TeamService.hash("fixture"+n),owner);
    }
    private void traverse(String path,int total,String idField) throws Exception {
        assertEquals(Math.min(20,total),page(path).get("items").size());
        String separator=path.contains("?")?"&":"?";
        var max=page(path+separator+"limit=50");assertEquals(Math.min(50,total),max.get("items").size());
        if(total>50){var terminal=page(path+separator+"limit=50&cursor="+max.get("nextCursor").asText());assertEquals(total-50,terminal.get("items").size());assertTrue(terminal.get("nextCursor").isNull());}
        var ids=new java.util.HashSet<String>();String cursor=null;int requests=0;
        do {
            var result=page(path+(path.contains("?")?"&":"?")+"limit=20"+(cursor==null?"":"&cursor="+cursor));
            assertEquals(total,result.get("totalCount").asInt());assertTrue(result.get("items").size()<=20);
            result.get("items").forEach(row->assertTrue(ids.add(row.get(idField).asText()),"Duplicate boundary row"));
            cursor=result.get("nextCursor").isNull()?null:result.get("nextCursor").asText();assertTrue(++requests<10);
        } while(cursor!=null);
        assertEquals(total,ids.size());
    }
    @Test void organizationAndProjectPagesTraverseTimestampTiesAndEnforceScope() throws Exception {
        for(int n=0;n<51;n++){organization(owner,"org-"+n);project(organization,owner);}
        jdbc.update("UPDATE projectflow.organizations SET created_at=TIMESTAMPTZ '2026-11-12 00:00:00.123456+00'");
        jdbc.update("UPDATE projectflow.projects SET created_at=TIMESTAMPTZ '2026-11-12 00:00:00.123456+00'");
        traverse("/api/v1/organizations",52,"id");traverse(base(),53,"id");
        assertEquals(20,page(base()).get("items").size());assertEquals(50,page(base()+"?limit=50").get("items").size());
        String cursor=page(base()).get("nextCursor").asText();
        mvc.perform(get(base(otherOrganization)).param("cursor",cursor).with(as(otherOwner))).andExpect(status().isBadRequest());
        String own=page("/api/v1/organizations").get("nextCursor").asText();
        mvc.perform(get("/api/v1/organizations").param("cursor",own).with(as(otherOwner))).andExpect(status().isBadRequest());
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,owner);
        mvc.perform(get(base()).param("cursor",cursor).with(as(owner))).andExpect(status().isNotFound());
    }
    @Test void memberSearchCountsSelectedLookupAndNameTiesAreScoped() throws Exception {
        for(int n=0;n<51;n++)membership(organization,user("Same name"),"MEMBER");
        traverse(orgBase()+"/members?q=same",51,"id");
        var result=page(orgBase()+"/members?q=same");assertEquals(54,result.get("memberCount").asInt());assertEquals(1,result.get("ownerCount").asInt());
        String cursor=result.get("nextCursor").asText();
        mvc.perform(get(orgBase()+"/members").param("cursor",cursor).with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(get(orgBase()+"/members/"+member).with(as(owner))).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(member.toString()));
        mvc.perform(get(orgBase()+"/members/"+otherOwner).with(as(owner))).andExpect(status().isNotFound());
        mvc.perform(get(orgBase()+"/members").with(as(outsider))).andExpect(status().isNotFound());
        mvc.perform(delete(orgBase()+"/members/"+owner).with(as(owner))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("LAST_OWNER"));
    }
    @Test void historicalInvitationPagesRemainManagerOnlyAndExposeNoHashes() throws Exception {
        for(int n=0;n<51;n++)invitation(n);
        jdbc.update("UPDATE projectflow.organization_invitations SET revoked_at=now() WHERE email='invite1@example.test'");
        traverse(orgBase()+"/invitations",51,"id");
        String body=mvc.perform(get(orgBase()+"/invitations").with(as(admin))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertFalse(body.contains("tokenHash"));assertFalse(body.contains("token_hash"));assertFalse(body.contains("createdBy"));
        mvc.perform(get(orgBase()+"/invitations").with(as(member))).andExpect(status().isForbidden());
        mvc.perform(get(orgBase()+"/invitations").with(as(outsider))).andExpect(status().isNotFound());
        String cursor=page(orgBase()+"/invitations").get("nextCursor").asText();
        mvc.perform(get(orgBase()+"/members").param("cursor",cursor).with(as(owner))).andExpect(status().isBadRequest());
    }
    @Test void workloadPagesAggregateAllTasksAndKeepGlobalUnassignedTotals() throws Exception {
        for(int n=0;n<51;n++){
            UUID id=user(String.format("Person %03d",n));membership(organization,id,"MEMBER");
            jdbc.update("INSERT INTO projectflow.tasks(organization_id,project_id,title,created_by,assignee_id,story_points,status) SELECT ?,?,'Assigned',?,?,5,CASE WHEN n<=10 THEN 'DONE' ELSE 'IN_PROGRESS' END FROM generate_series(1,61)n",organization,project,owner,id);
        }
        seed(51);
        String path=base()+"/"+project+"/analytics/workload";traverse(path,51,"userId");
        var result=page(path+"?limit=1");var row=result.get("items").get(0);
        assertEquals(61,row.get("totalTasks").asInt());assertEquals(10,row.get("completedTasks").asInt());assertEquals(51,row.get("activeTasks").asInt());assertEquals(255,row.get("remainingStoryPoints").asInt());assertEquals(51,result.get("unassignedTasks").asInt());
        mvc.perform(get(base()+"/"+siblingProject+"/analytics/workload").param("cursor",result.get("nextCursor").asText()).with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(get(path).with(as(outsider))).andExpect(status().isNotFound());
    }
    @Test void historyUsesAscendingTimestampUuidOrderAndScopedParentAuthorization() throws Exception {
        UUID sprint=sprint();
        jdbc.update("INSERT INTO projectflow.sprint_history(organization_id,project_id,sprint_id,actor_id,action,created_at) SELECT ?,?,?,?,'UPDATED',TIMESTAMPTZ '2026-11-12 00:00:00.123456+00' FROM generate_series(1,51)",organization,project,sprint,owner);
        String path=base()+"/"+project+"/sprints/"+sprint+"/history";traverse(path,51,"id");
        var first=page(path+"?limit=50");assertEquals(50,first.get("items").size());
        var expected=jdbc.queryForList("SELECT id::text FROM projectflow.sprint_history WHERE sprint_id=? ORDER BY created_at,id",String.class,sprint);
        for(int n=0;n<50;n++)assertEquals(expected.get(n),first.get("items").get(n).get("id").asText());
        mvc.perform(get(base()+"/"+siblingProject+"/sprints/"+sprint+"/history").with(as(owner))).andExpect(status().isNotFound());
        mvc.perform(get(path).with(as(outsider))).andExpect(status().isNotFound());
        mvc.perform(get(base()+"/"+project+"/sprints/"+sprint()+"/history").param("cursor",first.get("nextCursor").asText()).with(as(owner))).andExpect(status().isBadRequest());
    }
    @Test void everyCollectionRejectsUnboundedOrAmbiguousParametersAndRequiresAuthentication() throws Exception {
        UUID sprint=sprint();
        for(String path:java.util.List.of("/api/v1/organizations",base(),orgBase()+"/members",orgBase()+"/invitations",base()+"/"+project+"/analytics/workload",base()+"/"+project+"/sprints/"+sprint+"/history")){
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            for(String query:java.util.List.of("limit=0","limit=51","limit=01","limit=-1","limit=abc","limit=20&limit=21","sort=name","cursor=","cursor=not_a_cursor","cursor="+"A".repeat(1025)))
                mvc.perform(get(path+"?"+query).with(as(owner))).andExpect(status().isBadRequest());
        }
    }    @Test void authorizationIsRecheckedOnEveryPageAfterMembershipAndRoleChanges() throws Exception {
        for(int n=0;n<21;n++)invitation(n);
        String invites=orgBase()+"/invitations",cursor=page(invites).get("nextCursor").asText();
        jdbc.update("UPDATE projectflow.organization_memberships SET role='MEMBER' WHERE organization_id=? AND user_id=?",organization,admin);
        mvc.perform(get(invites).param("cursor",cursor).with(as(admin))).andExpect(status().isForbidden());
        UUID sprint=sprint();
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member);
        for(String path:java.util.List.of(base(),orgBase()+"/members",orgBase()+"/members/"+owner,invites,base()+"/"+project+"/analytics/workload",base()+"/"+project+"/sprints/"+sprint+"/history"))
            mvc.perform(get(path).with(as(member))).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/organizations").with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(0)).andExpect(jsonPath("$.items").isEmpty());
    }

    private UUID mineTask(UUID org,UUID proj,UUID actor,UUID assignee,String title) {
        return jdbc.queryForObject("INSERT INTO projectflow.tasks(organization_id,project_id,created_by,assignee_id,title) VALUES (?,?,?,?,?) RETURNING id",UUID.class,org,proj,actor,assignee,title);
    }
    private String mine(){return "/api/v1/organizations/"+organization+"/tasks/mine";}
    @Test void myTasksScopesAssignmentAcrossProjectsAndOrganizations() throws Exception {
        UUID a=mineTask(organization,project,owner,member,"Alpha"),b=mineTask(organization,siblingProject,owner,member,"Beta");
        mineTask(organization,project,owner,null,"Unassigned");mineTask(organization,project,owner,admin,"Someone else");
        membership(otherOrganization,member,"MEMBER");mineTask(otherOrganization,otherProject,otherOwner,member,"Other tenant");
        mvc.perform(get(mine()).with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(2)).andExpect(jsonPath("$.items.length()").value(2)).andExpect(jsonPath("$.items[0].assigneeName").value("Member"));
        mvc.perform(get(mine()).with(as(outsider))).andExpect(status().isNotFound());
        mvc.perform(get(mine())).andExpect(status().isUnauthorized());
        mvc.perform(get(mine()).with(as(owner))).andExpect(jsonPath("$.totalCount").value(0));
        mvc.perform(get(mine()).param("projectId",otherProject.toString()).with(as(member))).andExpect(status().isNotFound());
        for(String query:java.util.List.of("userId="+owner,"sort=UNSAFE","limit=51","status=INVALID","sprint=bad","status=TODO&status=DONE"))
            mvc.perform(get(mine()+"?"+query).with(as(member))).andExpect(status().isBadRequest());
        mvc.perform(get(mine()).param("q",String.valueOf((char)0)).with(as(member))).andExpect(status().isBadRequest());
        assertNotEquals(a,b);
    }
    @Test void myTasksKeysetsAreBoundToActorFiltersAndSort() throws Exception {
        for(int i=0;i<12;i++)mineTask(organization,i%2==0?project:siblingProject,owner,member,String.format("Task %02d",i));
        var ids=new java.util.HashSet<String>();String cursor=null;
        do {
            var req=get(mine()).param("limit","3").param("sort","NAME_ASC").with(as(member));if(cursor!=null)req.param("cursor",cursor);
            var body=mapper.readTree(mvc.perform(req).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
            assertEquals(12,body.get("totalCount").asInt());for(var row:body.get("items"))assertTrue(ids.add(row.get("task").get("id").asText()));
            cursor=body.get("nextCursor").isNull()?null:body.get("nextCursor").asText();
            if(cursor!=null){mvc.perform(get(mine()).param("sort","NAME_ASC").param("cursor",cursor).with(as(owner))).andExpect(status().isBadRequest());mvc.perform(get(mine()).param("sort","NAME_ASC").param("q","Task 01").param("cursor",cursor).with(as(member))).andExpect(status().isBadRequest());}
        }while(cursor!=null);
        assertEquals(12,ids.size());
        mvc.perform(get(mine()).param("q"," TASK   01 ").with(as(member))).andExpect(jsonPath("$.totalCount").value(1));
        mvc.perform(get(mine()).param("projectId",project.toString()).with(as(member))).andExpect(jsonPath("$.totalCount").value(6));
        jdbc.update("UPDATE projectflow.tasks SET priority='HIGH',status='TODO' WHERE organization_id=? AND title='Task 01'",organization);
        mvc.perform(get(mine()).param("status","TODO").param("priority","HIGH").with(as(member))).andExpect(jsonPath("$.totalCount").value(1));
        for(String order:java.util.List.of("CREATED_ASC","CREATED_DESC"))mvc.perform(get(mine()).param("sort",order).with(as(member))).andExpect(status().isOk());
    }
    @Test void myTasksPreservesStatusPermissionsSprintLabelsAndMembershipRevocation() throws Exception {
        UUID task=mineTask(organization,project,owner,member,"Assigned work"),s=sprint();jdbc.update("UPDATE projectflow.tasks SET sprint_id=? WHERE id=?",s,task);
        mvc.perform(get(mine()).param("sprint",s.toString()).with(as(member))).andExpect(jsonPath("$.items[0].sprintName").value("Sprint"));
        mvc.perform(get(mine()).param("sprint","none").with(as(member))).andExpect(jsonPath("$.totalCount").value(0));
        mvc.perform(patch(tasks()+"/"+task).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isOk());
        mvc.perform(get(mine()).param("status","DONE").with(as(member))).andExpect(jsonPath("$.totalCount").value(1));
        UUID other=mineTask(organization,project,owner,admin,"Not yours");
        mvc.perform(patch(tasks()+"/"+other).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isForbidden());
        jdbc.update("UPDATE projectflow.tasks SET assignee_id=NULL WHERE id=?",task);mvc.perform(get(mine()).with(as(member))).andExpect(jsonPath("$.totalCount").value(0));
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member);
        mvc.perform(get(mine()).with(as(member))).andExpect(status().isNotFound());
    }

    private String orgActivity(){return "/api/v1/organizations/"+organization+"/activity";}
    @Test void organizationActivityReusesRealRecordsAndRejectsOutsiders() throws Exception {
        UUID task=assigned();
        mvc.perform(patch(tasks()+"/"+task).with(as(member)).contentType("application/json").content("{\"status\":\"DONE\"}")).andExpect(status().isOk());
        mvc.perform(patch(tasks()+"/"+task).with(as(owner)).contentType("application/json").content("{\"priority\":\"HIGH\"}")).andExpect(status().isOk());
        mvc.perform(patch(tasks()+"/"+task).with(as(owner)).contentType("application/json").content("{\"assigneeId\":\""+admin+"\"}")).andExpect(status().isOk());
        mvc.perform(get(orgActivity()).with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(6)); // 2 projects + task creation/assignment/status/priority.
        mvc.perform(get(orgActivity()).param("type","STATUS_CHANGED").param("actorId",member.toString()).with(as(owner))).andExpect(jsonPath("$.items[0].actorName").value("Member")).andExpect(jsonPath("$.items[0].taskId").value(task.toString()));
        mvc.perform(get(orgActivity()).param("projectId",siblingProject.toString()).with(as(member))).andExpect(jsonPath("$.totalCount").value(1));
        mvc.perform(get(orgActivity()).with(as(outsider))).andExpect(status().isNotFound());mvc.perform(get(orgActivity())).andExpect(status().isUnauthorized());
        mvc.perform(get(orgActivity()).param("projectId",otherProject.toString()).with(as(member))).andExpect(status().isNotFound());
        for(String type:java.util.List.of("PROJECT_UPDATED","MEMBER_REMOVED","COMMENT_CREATED"))mvc.perform(get(orgActivity()).param("type",type).with(as(owner))).andExpect(status().isBadRequest());
        jdbc.update("UPDATE projectflow.projects SET name='Updated name',updated_at=clock_timestamp() WHERE id=?",project);
        mvc.perform(get(orgActivity()).param("type","PROJECT_CREATED").with(as(member))).andExpect(jsonPath("$.totalCount").value(2));
        membership(otherOrganization,member,"MEMBER");mineTask(otherOrganization,otherProject,otherOwner,member,"Other workspace task");
        mvc.perform(get(orgActivity()).param("type","PROJECT_CREATED").with(as(member))).andExpect(jsonPath("$.totalCount").value(2));
    }
    @Test void activityPaginationHandlesCrossSourceUuidCollisionsAndDeletedBoundaries() throws Exception {
        UUID task=mineTask(organization,project,owner,member,"Audited");UUID shared=project;
        jdbc.update("INSERT INTO projectflow.task_activity(id,organization_id,task_id,actor_id,event_type,created_at) VALUES (?,?,?,?,'TASK_CREATED',TIMESTAMPTZ '2026-11-01 12:00:00.123456+00')",shared,organization,task,member);
        jdbc.update("UPDATE projectflow.projects SET created_at=TIMESTAMPTZ '2026-11-01 12:00:00.123456+00' WHERE organization_id=?",organization);
        UUID sprint=sprint();jdbc.update("INSERT INTO projectflow.sprint_history(id,organization_id,project_id,sprint_id,actor_id,action,created_at) VALUES (?,?,?,?,?,'CREATED',TIMESTAMPTZ '2026-11-01 12:00:00.123456+00')",shared,organization,project,sprint,owner);
        var ids=new java.util.HashSet<String>();String cursor=null;int pages=0;
        do{var request=get(orgActivity()).param("limit","1").with(as(member));if(cursor!=null)request.param("cursor",cursor);
           var body=mapper.readTree(mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
           for(var row:body.get("items"))assertTrue(ids.add(row.get("id").asText()));cursor=body.get("nextCursor").isNull()?null:body.get("nextCursor").asText();pages++;
           if(cursor!=null){mvc.perform(get(orgActivity()).param("cursor",cursor).with(as(owner))).andExpect(status().isBadRequest());mvc.perform(get(orgActivity()).param("cursor",cursor).param("type","PROJECT_CREATED").with(as(member))).andExpect(status().isBadRequest());}
        }while(cursor!=null&&pages<10);
        assertEquals(4,ids.size());assertTrue(ids.contains("TASK:"+shared));assertTrue(ids.contains("SPRINT:"+shared));assertTrue(ids.contains("PROJECT:"+shared));
        var first=mapper.readTree(mvc.perform(get(orgActivity()).param("limit","1").with(as(member))).andReturn().getResponse().getContentAsString());String boundary=first.get("nextCursor").asText();
        jdbc.update("DELETE FROM projectflow.tasks WHERE id=?",task); // Cascades task audit, not a synthetic deletion event.
        mvc.perform(get(orgActivity()).param("cursor",boundary).with(as(member))).andExpect(status().isOk());
        mvc.perform(get(orgActivity()).param("type","TASK_CREATED").with(as(member))).andExpect(jsonPath("$.totalCount").value(0));
        jdbc.update("UPDATE projectflow.sprint_history SET actor_id=? WHERE sprint_id=?",admin,sprint);
        jdbc.update("DELETE FROM projectflow.app_users WHERE id=?",admin);
        mvc.perform(get(orgActivity()).param("type","SPRINT_CREATED").with(as(member))).andExpect(jsonPath("$.items[0].actorName").isEmpty());
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member);
        mvc.perform(get(orgActivity()).with(as(member))).andExpect(status().isNotFound());
    }

    @Test void invitationAcceptanceActivityIsManagerOnlyAndContainsNoDeliverySecrets() throws Exception {
        invitation(99);
        jdbc.update("UPDATE projectflow.organization_invitations SET accepted_at=clock_timestamp(),accepted_by=? WHERE organization_id=?",member,organization);
        var response=mvc.perform(get(orgActivity()).param("type","INVITATION_ACCEPTED").with(as(owner))).andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(1)).andExpect(jsonPath("$.items[0].actorName").value("Member")).andExpect(jsonPath("$.items[0].projectId").isEmpty()).andReturn().getResponse().getContentAsString();
        assertFalse(response.contains("token_hash"));assertFalse(response.contains("email"));assertFalse(response.contains("@example.test"));
        mvc.perform(get(orgActivity()).param("type","INVITATION_ACCEPTED").with(as(member))).andExpect(status().isForbidden());
        mvc.perform(get(orgActivity()).with(as(member))).andExpect(jsonPath("$.totalCount").value(2));
        mvc.perform(get(orgActivity()).param("type","INVITATION_ACCEPTED").with(as(admin))).andExpect(status().isOk());
    }

}
