package com.projectflow.backend;

import java.sql.DriverManager;
import java.util.UUID;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {
    "logging.level.root=WARN", "debug=false", "spring.devtools.add-properties=false",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"
})
class LockOrderingIntegrationTests {
    private static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) throws Exception {
        // Deliberately no external database override: this reproduction must stay disposable.
        database.start();
        try(var connection=DriverManager.getConnection(database.getJdbcUrl(),database.getUsername(),database.getPassword());var statement=connection.createStatement()){
            statement.execute("CREATE SCHEMA auth");
            statement.execute("CREATE TABLE auth.users(id UUID PRIMARY KEY)");
        }
        registry.add("spring.datasource.url",database::getJdbcUrl);
        registry.add("spring.datasource.username",database::getUsername);
        registry.add("spring.datasource.password",database::getPassword);
    }
    @AfterAll static void stopDatabase(){database.stop();}
    @Autowired JdbcTemplate jdbc;
    private UUID owner,admin,member,organization,project;
    private UUID user(String name){
        UUID id=UUID.randomUUID();jdbc.update("INSERT INTO auth.users(id) VALUES (?)",id);
        jdbc.update("INSERT INTO projectflow.app_users(id,full_name) VALUES (?,?)",id,name);return id;
    }
    @BeforeEach void reset(){
        jdbc.execute("TRUNCATE projectflow.organizations,projectflow.app_users,auth.users CASCADE");
        owner=user("Owner");admin=user("Admin");member=user("Member");organization=UUID.randomUUID();project=UUID.randomUUID();
        jdbc.update("INSERT INTO projectflow.organizations(id,name,slug,created_by) VALUES (?,'Test organization','lock-test',?)",organization,owner);
        for(var entry:java.util.Map.of(owner,"OWNER",admin,"ADMIN",member,"MEMBER").entrySet())
            jdbc.update("INSERT INTO projectflow.organization_memberships(organization_id,user_id,role) VALUES (?,?,?)",organization,entry.getKey(),entry.getValue());
        jdbc.update("INSERT INTO projectflow.projects(id,organization_id,name,created_by) VALUES (?,?,'Test project',?)",project,organization,owner);
    }
    @Autowired javax.sql.DataSource dataSource;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Autowired com.projectflow.backend.task.TaskService tasks;
    @Autowired com.projectflow.backend.team.TeamService team;
    private UUID assigned(UUID assignee) {
        return jdbc.queryForObject("INSERT INTO projectflow.tasks(organization_id,project_id,title,created_by,assignee_id) VALUES (?,?,'Task',?,?) RETURNING id",UUID.class,organization,project,owner,assignee);
    }
    private void sql(java.sql.Connection c,String sql,Object...args) throws Exception {
        try(var statement=c.prepareStatement(sql)){for(int n=0;n<args.length;n++)statement.setObject(n+1,args[n]);statement.execute();}
    }
    private int pid(java.sql.Connection c) throws Exception {
        try(var statement=c.createStatement();var result=statement.executeQuery("SELECT pg_backend_pid()")){result.next();return result.getInt(1);}
    }
    private void blocked(int waiter,int holder) throws Exception {
        long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(10);
        while(System.nanoTime()<deadline){
            if(Boolean.TRUE.equals(jdbc.queryForObject("SELECT ?=ANY(pg_blocking_pids(?))",Boolean.class,holder,waiter)))return;
            Thread.sleep(20);
        }
        fail("Expected transaction lock wait was not observed");
    }
    private void await(java.util.concurrent.CountDownLatch latch) {
        try{assertTrue(latch.await(15,java.util.concurrent.TimeUnit.SECONDS),"Transaction barrier timed out");}
        catch(InterruptedException ex){Thread.currentThread().interrupt();throw new AssertionError(ex);}
    }
    private String finish(java.sql.Connection c,String query,Object...args) {
        try{sql(c,query,args);c.commit();return "COMMIT";}
        catch(Exception ex){try{c.rollback();}catch(Exception ignored){}return ex instanceof java.sql.SQLException error?error.getSQLState():ex.getClass().getSimpleName();}
    }
    @Test @Timeout(45) void legacyMembershipTaskInversionReproducesPostgresDeadlock() throws Exception {
        UUID task=assigned(member);
        try(var removing=dataSource.getConnection();var updating=dataSource.getConnection();var executor=java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()){
            removing.setAutoCommit(false);updating.setAutoCommit(false);
            sql(removing,"SET LOCAL statement_timeout='15s'");sql(updating,"SET LOCAL statement_timeout='15s'");
            // Exact conflicting order from the pre-fix service paths. No production code bypass in the regression tests below.
            sql(removing,"SELECT id FROM projectflow.organizations WHERE id=? FOR NO KEY UPDATE",organization);
            sql(removing,"SELECT id FROM projectflow.tasks WHERE id=? FOR UPDATE",task);
            sql(updating,"SELECT role FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=? FOR SHARE",organization,member);
            int removePid=pid(removing),updatePid=pid(updating);
            var remove=executor.submit(()->finish(removing,"DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,member));
            blocked(removePid,updatePid);
            var update=executor.submit(()->finish(updating,"SELECT id FROM projectflow.tasks WHERE id=? FOR UPDATE",task));
            var results=java.util.List.of(remove.get(20,java.util.concurrent.TimeUnit.SECONDS),update.get(20,java.util.concurrent.TimeUnit.SECONDS));
            assertTrue(results.contains("40P01"),"Legacy ordering must reproduce a real PostgreSQL deadlock");assertTrue(results.contains("COMMIT"));
        }
    }
    private void overlap(boolean removalFirst,boolean assignment) throws Exception {
        UUID task=assigned(member);var held=new java.util.concurrent.CountDownLatch(1);var release=new java.util.concurrent.CountDownLatch(1);var started=new java.util.concurrent.CountDownLatch(1);
        var firstPid=new java.util.concurrent.atomic.AtomicInteger();var secondPid=new java.util.concurrent.atomic.AtomicInteger();
        var tx=new org.springframework.transaction.support.TransactionTemplate(transactions);
        var status=com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("status","IN_PROGRESS"));
        var assign=com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("assigneeId",member.toString()));
        try(var executor=java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()){
            var first=executor.submit(()->tx.execute(ignored->{
                jdbc.execute("SET LOCAL statement_timeout='20s'");firstPid.set(jdbc.queryForObject("SELECT pg_backend_pid()",Integer.class));
                if(removalFirst)team.remove(organization,member,owner);else tasks.update(organization,project,task,member,status);
                held.countDown();await(release);return true;
            }));
            await(held);
            var second=executor.submit(()->{
                try{return tx.execute(ignored->{
                    jdbc.execute("SET LOCAL statement_timeout='20s'");secondPid.set(jdbc.queryForObject("SELECT pg_backend_pid()",Integer.class));started.countDown();
                    if(removalFirst)tasks.update(organization,project,task,assignment?owner:member,assignment?assign:status);else team.remove(organization,member,owner);
                    return "OK";
                });}catch(com.projectflow.backend.api.ApiException ex){return ex.code;}
            });
            try{await(started);blocked(secondPid.get(),firstPid.get());}finally{release.countDown();}
            assertTrue(first.get(20,java.util.concurrent.TimeUnit.SECONDS));
            String result=second.get(20,java.util.concurrent.TimeUnit.SECONDS);
            assertEquals(removalFirst?(assignment?"INVALID_ASSIGNEE":"ORGANIZATION_NOT_FOUND"):"OK",result);
        } finally{release.countDown();}
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",Integer.class,organization,member));
        assertNull(jdbc.queryForObject("SELECT assignee_id FROM projectflow.tasks WHERE id=?",UUID.class,task));
        assertEquals(removalFirst?"BACKLOG":"IN_PROGRESS",jdbc.queryForObject("SELECT status FROM projectflow.tasks WHERE id=?",String.class,task));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.task_activity WHERE task_id=? AND event_type='ASSIGNEE_CHANGED'",Integer.class,task));
    }
    @Test @Timeout(60) void updateThenRemovalBothCommitWithoutLosingAuditOrUnassignment() throws Exception {overlap(false,false);}
    @Test @Timeout(60) void removalThenUpdateRejectsRevokedMemberAfterWaiting() throws Exception {overlap(true,false);}
    @Test @Timeout(60) void removalThenAssignmentRejectsRemovedRecipientAtomically() throws Exception {overlap(true,true);}
    @Test @Timeout(45) void normalWritersRetainCompatibleOrganizationLocks() throws Exception {
        UUID firstTask=assigned(member),secondTask=assigned(admin);
        var held=new java.util.concurrent.CountDownLatch(1);var release=new java.util.concurrent.CountDownLatch(1);
        var tx=new org.springframework.transaction.support.TransactionTemplate(transactions);
        var input=com.projectflow.backend.task.TaskRequest.fromJson(java.util.Map.of("status","TODO"));
        try(var executor=java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()){
            var first=executor.submit(()->tx.execute(ignored->{tasks.update(organization,project,firstTask,member,input);held.countDown();await(release);return true;}));
            try{await(held);var second=executor.submit(()->tasks.update(organization,project,secondTask,admin,input));assertEquals("TODO",second.get(10,java.util.concurrent.TimeUnit.SECONDS).status().name());}
            finally{release.countDown();}
            assertTrue(first.get(20,java.util.concurrent.TimeUnit.SECONDS));
        }
    }
}
