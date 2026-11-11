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
class AnalyticsIntegrationTests {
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
    private String analytics(String kind) { return base()+"/"+project+"/analytics/"+kind; }
    @Test void emptyProjectAndMissingEstimates() throws Exception {
        mvc.perform(get(analytics("overview")).with(as(member))).andExpect(status().isOk())
            .andExpect(header().string("Cache-Control","no-store"))
            .andExpect(jsonPath("$.totalTasks").value(0)).andExpect(jsonPath("$.totalStoryPoints").isEmpty())
            .andExpect(jsonPath("$.completionPercentage").value(0));
        mvc.perform(get(analytics("sprints")).with(as(owner))).andExpect(status().isOk())
            .andExpect(jsonPath("$.completedSprints").value(0)).andExpect(jsonPath("$.activeSprint").isEmpty())
            .andExpect(jsonPath("$.averageVelocity").isEmpty()).andExpect(jsonPath("$.recentSprints").isEmpty());
        mvc.perform(get(analytics("workload")).with(as(admin))).andExpect(status().isOk())
            .andExpect(jsonPath("$.members").isEmpty()).andExpect(jsonPath("$.unassignedTasks").value(0));
        create(owner,"{\"title\":\"No estimate\"}");
        mvc.perform(get(analytics("overview")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.estimatedTasks").value(0)).andExpect(jsonPath("$.totalStoryPoints").isEmpty());
    }
    @Test void taskAggregatesUseCurrentStateAndUtcDueDates() throws Exception {
        for(String state:new String[]{"BACKLOG","TODO","IN_PROGRESS","IN_REVIEW","DONE"}) {
            UUID id=create(owner,"{\"title\":\"Work\",\"status\":\""+state+"\"}");
            jdbc.update("UPDATE projectflow.tasks SET due_date=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date-1,story_points=3 WHERE id=?",id);
        }
        create(owner,"{\"title\":\"No estimate\"}");
        UUID today=create(owner,"{\"title\":\"Today\"}");
        jdbc.update("UPDATE projectflow.tasks SET due_date=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date WHERE id=?",today);
        jdbc.update("INSERT INTO projectflow.tasks(organization_id,project_id,title,created_by,story_points) VALUES (?,?,'Sibling',?,21)",organization,siblingProject,owner);
        mvc.perform(get(analytics("overview")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.totalTasks").value(7)).andExpect(jsonPath("$.completedTasks").value(1))
            .andExpect(jsonPath("$.inProgressTasks").value(1)).andExpect(jsonPath("$.todoTasks").value(1))
            .andExpect(jsonPath("$.backlogTasks").value(3)).andExpect(jsonPath("$.inReviewTasks").value(1))
            .andExpect(jsonPath("$.overdueTasks").value(4)).andExpect(jsonPath("$.unassignedOpenTasks").value(6))
            .andExpect(jsonPath("$.estimatedTasks").value(5)).andExpect(jsonPath("$.totalStoryPoints").value(15))
            .andExpect(jsonPath("$.completionPercentage").value(14.29));
    }
    @Test void workloadIsCurrentProjectAllocationWithoutEmails() throws Exception {
        UUID first=assigned(),second=assigned();
        jdbc.update("UPDATE projectflow.tasks SET story_points=5 WHERE id=?",first);
        jdbc.update("UPDATE projectflow.tasks SET status='DONE',story_points=8 WHERE id=?",second);
        create(owner,"{\"title\":\"Unassigned\"}");
        jdbc.update("INSERT INTO projectflow.tasks(organization_id,project_id,title,created_by,assignee_id) VALUES (?,?,'Sibling',?,?)",organization,siblingProject,owner,admin);
        mvc.perform(get(analytics("workload")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.members.length()").value(1)).andExpect(jsonPath("$.members[0].userId").value(member.toString()))
            .andExpect(jsonPath("$.members[0].totalTasks").value(2)).andExpect(jsonPath("$.members[0].completedTasks").value(1))
            .andExpect(jsonPath("$.members[0].activeTasks").value(1)).andExpect(jsonPath("$.members[0].remainingStoryPoints").value(5))
            .andExpect(jsonPath("$.members[0].estimatedActiveTasks").value(1)).andExpect(jsonPath("$.members[0].email").doesNotExist())
            .andExpect(jsonPath("$.unassignedTasks").value(1));
        jdbc.update("UPDATE projectflow.tasks SET story_points=NULL WHERE id=?",first);
        mvc.perform(get(analytics("workload")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.members[0].remainingStoryPoints").isEmpty());
    }
    private UUID sprint(String name,int total,int done,int points,int completed) {
        UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO projectflow.sprints(id,organization_id,project_id,name,start_date,end_date,status,started_at,completed_at,snapshot_total_tasks,snapshot_completed_tasks,snapshot_total_points,snapshot_completed_points) VALUES (?,?,?, ?,CURRENT_DATE,CURRENT_DATE,'COMPLETED',now(),clock_timestamp(),?,?,?,?)",id,organization,project,name,total,done,points,completed);
        return id;
    }
    @Test void velocityUsesSnapshotsAndPreservesZeroVersusMissing() throws Exception {
        UUID historical=sprint("Estimated",3,2,13,8);
        sprint("Zero completed",2,0,5,0); sprint("Unestimated",1,1,0,0);
        UUID task=create(owner,"{\"title\":\"Changed after completion\",\"status\":\"DONE\"}");
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=?,story_points=21 WHERE id=?",historical,task);
        jdbc.update("INSERT INTO projectflow.sprints(organization_id,project_id,name,start_date,end_date,status,started_at) VALUES (?,?,'Active',CURRENT_DATE,CURRENT_DATE,'ACTIVE',now())",organization,project);
        mvc.perform(get(analytics("sprints")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.completedSprints").value(3)).andExpect(jsonPath("$.averageVelocity").value(4))
            .andExpect(jsonPath("$.velocitySampleSize").value(2)).andExpect(jsonPath("$.recentSprints[0].completedStoryPoints").value(8))
            .andExpect(jsonPath("$.recentSprints[0].totalTasks").value(3)).andExpect(jsonPath("$.recentSprints[1].completedStoryPoints").value(0))
            .andExpect(jsonPath("$.recentSprints[2].completedStoryPoints").isEmpty())
            .andExpect(jsonPath("$.activeSprint.totalTasks").value(0));
    }
    @Test void activeProgressAndLifecycleCompletionAreSnapshotBased() throws Exception {
        String sprintBase=base()+"/"+project+"/sprints";
        var response=mvc.perform(post(sprintBase).with(as(owner)).contentType("application/json")
            .content("{\"name\":\"Lifecycle\",\"startDate\":\"2026-11-01\",\"endDate\":\"2026-11-14\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        UUID id=UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        UUID done=create(owner,"{\"title\":\"Done\",\"status\":\"DONE\"}"),open=create(owner,"{\"title\":\"Open\"}");
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=?,story_points=5 WHERE id IN (?,?)",id,done,open);
        mvc.perform(post(sprintBase+"/"+id+"/start").with(as(owner))).andExpect(status().isOk());
        mvc.perform(get(analytics("sprints")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.activeSprint.totalTasks").value(2)).andExpect(jsonPath("$.activeSprint.completedTasks").value(1))
            .andExpect(jsonPath("$.activeSprint.completionPercentage").value(50));
        mvc.perform(post(sprintBase+"/"+id+"/complete").with(as(owner)).contentType("application/json")
            .content("{\"unfinishedAction\":\"BACKLOG\"}")).andExpect(status().isOk());
        jdbc.update("UPDATE projectflow.tasks SET status='TODO',story_points=21 WHERE id=?",done);
        mvc.perform(get(analytics("sprints")).with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.activeSprint").isEmpty()).andExpect(jsonPath("$.recentSprints[0].totalTasks").value(2))
            .andExpect(jsonPath("$.recentSprints[0].completedTasks").value(1)).andExpect(jsonPath("$.recentSprints[0].scopeStoryPoints").value(10))
            .andExpect(jsonPath("$.averageVelocity").value(5));
        assertNull(jdbc.queryForObject("SELECT sprint_id FROM projectflow.tasks WHERE id=?",UUID.class,open));
    }
    @Test void recentWindowIsBoundedAndAllTimeCountIsSeparate() throws Exception {
        for(int i=1;i<=8;i++) sprint("Sprint "+i,1,1,i,i);
        mvc.perform(get(analytics("sprints")).with(as(owner))).andExpect(status().isOk())
            .andExpect(jsonPath("$.completedSprints").value(8)).andExpect(jsonPath("$.recentSprints.length()").value(6))
            .andExpect(jsonPath("$.recentSprints[0].name").value("Sprint 3")).andExpect(jsonPath("$.averageVelocity").value(5.5));
    }
    @Test void everyEndpointRequiresAuthenticationAndExactTenantScope() throws Exception {
        for(String kind:new String[]{"overview","sprints","workload"}) {
            mvc.perform(get(analytics(kind))).andExpect(status().isUnauthorized());
            mvc.perform(get(analytics(kind)).with(as(outsider))).andExpect(status().isNotFound());
            mvc.perform(get(base()+"/"+otherProject+"/analytics/"+kind).with(as(member))).andExpect(status().isNotFound());
            mvc.perform(get(base(otherOrganization)+"/"+otherProject+"/analytics/"+kind).with(as(member))).andExpect(status().isNotFound());
            mvc.perform(get(base()+"/"+UUID.randomUUID()+"/analytics/"+kind).with(as(owner))).andExpect(status().isNotFound());
            mvc.perform(get(base()+"/invalid/analytics/"+kind).with(as(owner))).andExpect(status().isBadRequest());
        }
    }
}
