package com.projectflow.backend.analytics;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.project.ProjectRepository;

@Service
@Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
public class AnalyticsService {
    public record Overview(UUID organizationId, UUID projectId, LocalDate asOfDate, long totalTasks, long completedTasks,
        long inProgressTasks, long todoTasks, long backlogTasks, long inReviewTasks, long overdueTasks,
        long unassignedOpenTasks, long estimatedTasks, Long totalStoryPoints, double completionPercentage) {}
    public record SprintResult(UUID id, String name, OffsetDateTime completedAt, long totalTasks, long completedTasks,
        Long scopeStoryPoints, Long completedStoryPoints, double completionPercentage) {}
    public record Active(UUID id, String name, long totalTasks, long completedTasks, double completionPercentage) {}
    public record Sprints(UUID organizationId, UUID projectId, long completedSprints, Active activeSprint,
        List<SprintResult> recentSprints, Double averageVelocity, long velocitySampleSize) {}
    public record Member(UUID userId, String fullName, long totalTasks, long completedTasks, long activeTasks,
        long estimatedActiveTasks, Long remainingStoryPoints) {}
    public record Workload(UUID organizationId, UUID projectId, long unassignedTasks, long unassignedOpenTasks, List<Member> members) {}
    private final JdbcTemplate jdbc;
    private final ProjectRepository projects;
    public AnalyticsService(JdbcTemplate jdbc, ProjectRepository projects) { this.jdbc=jdbc; this.projects=projects; }
    private void scope(UUID org, UUID project, UUID user) {
        projects.membershipRole(org,user,false).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,"ORGANIZATION_NOT_FOUND","Organization not found."));
        projects.find(org,project).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND","Project not found."));
    }
    private static double percentage(long done,long total) { return total==0 ? 0 : Math.round(done*10000.0/total)/100.0; }
    public Overview overview(UUID org, UUID project, UUID user) {
        scope(org,project,user);
        return jdbc.queryForObject("""
            SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AS today, count(*) AS total,
              count(*) FILTER (WHERE status='DONE') AS done,
              count(*) FILTER (WHERE status='IN_PROGRESS') AS progressing,
              count(*) FILTER (WHERE status='TODO') AS todo,
              count(*) FILTER (WHERE status='BACKLOG') AS backlog,
              count(*) FILTER (WHERE status='IN_REVIEW') AS review,
              count(*) FILTER (WHERE status<>'DONE' AND due_date<(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date) AS overdue,
              count(*) FILTER (WHERE status<>'DONE' AND assignee_id IS NULL) AS unassigned,
              count(story_points) AS estimated, sum(story_points) AS points
            FROM projectflow.tasks WHERE organization_id=? AND project_id=?
            """, (r,n)->new Overview(org,project,r.getObject("today",LocalDate.class),r.getLong("total"),r.getLong("done"),r.getLong("progressing"),r.getLong("todo"),r.getLong("backlog"),r.getLong("review"),r.getLong("overdue"),r.getLong("unassigned"),r.getLong("estimated"),r.getObject("points",Long.class),percentage(r.getLong("done"),r.getLong("total"))),org,project);
    }
    public Sprints sprints(UUID org, UUID project, UUID user) {
        scope(org,project,user);
        long count=jdbc.queryForObject("SELECT count(*) FROM projectflow.sprints WHERE organization_id=? AND project_id=? AND status='COMPLETED'",Long.class,org,project);
        var recent=jdbc.query("""
            SELECT id,name,completed_at,snapshot_total_tasks AS total,snapshot_completed_tasks AS done,
              snapshot_total_points AS points,snapshot_completed_points AS done_points
            FROM projectflow.sprints WHERE organization_id=? AND project_id=? AND status='COMPLETED'
            ORDER BY completed_at DESC,id DESC LIMIT 6
            """,(r,n)->new SprintResult(r.getObject("id",UUID.class),r.getString("name"),r.getObject("completed_at",OffsetDateTime.class),r.getLong("total"),r.getLong("done"),r.getLong("points")==0?null:r.getLong("points"),r.getLong("points")==0?null:r.getLong("done_points"),percentage(r.getLong("done"),r.getLong("total"))),org,project);
        var ordered=new ArrayList<>(recent); Collections.reverse(ordered);
        var average=recent.stream().filter(s->s.completedStoryPoints()!=null).mapToLong(SprintResult::completedStoryPoints).average();
        var active=jdbc.query("""
            SELECT s.id,s.name,count(t.id) AS total,count(t.id) FILTER (WHERE t.status='DONE') AS done
            FROM projectflow.sprints s LEFT JOIN projectflow.tasks t ON t.sprint_id=s.id AND t.organization_id=s.organization_id AND t.project_id=s.project_id
            WHERE s.organization_id=? AND s.project_id=? AND s.status='ACTIVE' GROUP BY s.id
            """,(r,n)->new Active(r.getObject("id",UUID.class),r.getString("name"),r.getLong("total"),r.getLong("done"),percentage(r.getLong("done"),r.getLong("total"))),org,project);
        return new Sprints(org,project,count,active.isEmpty()?null:active.getFirst(),ordered,average.isPresent()?Math.round(average.getAsDouble()*100)/100.0:null,recent.stream().filter(s->s.completedStoryPoints()!=null).count());
    }
    public Workload workload(UUID org, UUID project, UUID user) {
        scope(org,project,user);
        var members=jdbc.query("""
            SELECT u.id,u.full_name,count(*) AS total,count(*) FILTER (WHERE t.status='DONE') AS done,
              count(*) FILTER (WHERE t.status<>'DONE') AS active,
              count(t.story_points) FILTER (WHERE t.status<>'DONE') AS estimated,
              sum(t.story_points) FILTER (WHERE t.status<>'DONE') AS points
            FROM projectflow.tasks t JOIN projectflow.organization_memberships m ON m.organization_id=t.organization_id AND m.user_id=t.assignee_id
            JOIN projectflow.app_users u ON u.id=m.user_id
            WHERE t.organization_id=? AND t.project_id=? GROUP BY u.id ORDER BY u.full_name,u.id
            """,(r,n)->new Member(r.getObject("id",UUID.class),r.getString("full_name"),r.getLong("total"),r.getLong("done"),r.getLong("active"),r.getLong("estimated"),r.getObject("points",Long.class)),org,project);
        return jdbc.queryForObject("""
            SELECT count(*) AS total,count(*) FILTER (WHERE status<>'DONE') AS active
            FROM projectflow.tasks WHERE organization_id=? AND project_id=? AND assignee_id IS NULL
            """,(r,n)->new Workload(org,project,r.getLong("total"),r.getLong("active"),members),org,project);
    }
}
