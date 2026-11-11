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
    public List<Task> list(UUID organization, UUID project) {
        return jdbc.query("SELECT * FROM projectflow.tasks WHERE organization_id = ? AND project_id = ? ORDER BY created_at, id", MAPPER, organization, project);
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
