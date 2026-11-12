package com.projectflow.backend.task;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Repository;

@Repository
public class TaskRepository {
    private final JdbcTemplate jdbc;
    public TaskRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    private static final RowMapper<Task> MAPPER = (rs, row) -> new Task(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class), rs.getObject("project_id", UUID.class),
            rs.getString("title"), rs.getString("description"), TaskStatus.valueOf(rs.getString("status")),
            TaskPriority.valueOf(rs.getString("priority")), rs.getObject("due_date", LocalDate.class),
            rs.getObject("assignee_id", UUID.class), rs.getObject("created_by", UUID.class),
            rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class), rs.getObject("sprint_id", UUID.class), rs.getObject("story_points", Integer.class));
    public Task create(UUID organization, UUID project, UUID user, TaskRequest request) {
        return jdbc.query("""
                INSERT INTO projectflow.tasks (organization_id, project_id, title, description, status, priority, due_date, assignee_id, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
                """, MAPPER, organization, project, request.title().strip(), request.description(),
                request.status() == null ? "BACKLOG" : request.status().name(),
                request.priority() == null ? "MEDIUM" : request.priority().name(), request.dueDate(), request.assigneeId(), user).getFirst();
    }
    /** All predicates are bound; only server-selected SQL fragments are concatenated. */
    private String filtered(UUID org, UUID project, String sprint, TaskStatus status, List<Object> args) {
        args.add(org); args.add(project);
        String sql=" WHERE organization_id=? AND project_id=?";
        if (sprint.equals("backlog")) sql+=" AND sprint_id IS NULL";
        else if (sprint.equals("none")) sql+=" AND FALSE";
        else if (!sprint.equals("all")) { sql+=" AND sprint_id=?"; args.add(UUID.fromString(sprint)); }
        if (status!=null) { sql+=" AND status=?"; args.add(status.name()); }
        return sql;
    }
    public List<Task> page(UUID org, UUID project, String sprint, TaskStatus status,
                          com.projectflow.backend.pagination.CursorCodec.TimestampPosition after, int limit) {
        var args=new ArrayList<Object>(); String where=filtered(org,project,sprint,status,args);
        if (after!=null) { where+=" AND (created_at,id) > (?,?)"; args.add(after.at()); args.add(after.id()); }
        args.add(limit);
        return jdbc.query("SELECT * FROM projectflow.tasks"+where+" ORDER BY created_at,id LIMIT ?",MAPPER,args.toArray());
    }
    public Map<TaskStatus,Long> counts(UUID org, UUID project, String sprint, TaskStatus status) {
        var args=new ArrayList<Object>(); String where=filtered(org,project,sprint,status,args);
        var counts=new EnumMap<TaskStatus,Long>(TaskStatus.class);
        for (var value:TaskStatus.values()) counts.put(value,0L);
        jdbc.query("SELECT status,count(*) AS total FROM projectflow.tasks"+where+" GROUP BY status",rs->{
            counts.put(TaskStatus.valueOf(rs.getString("status")),rs.getLong("total"));
        },args.toArray());
        return Collections.unmodifiableMap(counts);
    }
    public Optional<UUID> sprint(UUID org, UUID project, UUID id) {
        return jdbc.query("SELECT id FROM projectflow.sprints WHERE organization_id=? AND project_id=? AND id=?",
                (r,n)->r.getObject(1,UUID.class),org,project,id).stream().findFirst();
    }
    public Optional<UUID> activeSprint(UUID org, UUID project) {
        return jdbc.query("SELECT id FROM projectflow.sprints WHERE organization_id=? AND project_id=? AND status='ACTIVE'",
                (r,n)->r.getObject(1,UUID.class),org,project).stream().findFirst();
    }
    public Optional<Task> find(UUID organization, UUID project, UUID task, boolean lock) {
        return jdbc.query("SELECT * FROM projectflow.tasks WHERE organization_id = ? AND project_id = ? AND id = ?" + (lock ? " FOR UPDATE" : ""),
                MAPPER, organization, project, task).stream().findFirst();
    }
    public Task update(UUID organization, UUID project, UUID task, TaskRequest request) {
        return jdbc.query("""
                UPDATE projectflow.tasks SET title = COALESCE(?, title),
                    description = CASE WHEN ? THEN ? ELSE description END,
                    status = COALESCE(?, status), priority = COALESCE(?, priority),
                    due_date = CASE WHEN ? THEN CAST(? AS date) ELSE due_date END,
                    assignee_id = CASE WHEN ? THEN CAST(? AS uuid) ELSE assignee_id END,
                    updated_at = clock_timestamp()
                WHERE organization_id = ? AND project_id = ? AND id = ? RETURNING *
                """, MAPPER, request.title() == null ? null : request.title().strip(),
                request.provided().contains("description"), request.description(),
                request.status() == null ? null : request.status().name(), request.priority() == null ? null : request.priority().name(),
                request.provided().contains("dueDate"), request.dueDate(),
                request.provided().contains("assigneeId"), request.assigneeId(), organization, project, task).getFirst();
    }
}
