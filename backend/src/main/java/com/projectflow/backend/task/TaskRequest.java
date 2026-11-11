package com.projectflow.backend.task;

import java.time.LocalDate;
import java.util.*;
import com.fasterxml.jackson.annotation.JsonCreator;
import jakarta.validation.constraints.Size;

/** Whitelisted, presence-aware input; null clears only optional fields. */
public record TaskRequest(@Size(max = 150) String title, @Size(max = 5000) String description,
                          TaskStatus status, TaskPriority priority, LocalDate dueDate, UUID assigneeId,
                          Set<String> provided) {
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static TaskRequest fromJson(Map<String, Object> fields) {
        if (fields == null || fields.isEmpty() || !Set.of("title", "description", "status", "priority", "dueDate", "assigneeId").containsAll(fields.keySet())) {
            throw new IllegalArgumentException("Invalid task fields");
        }
        String title = null;
        if (fields.containsKey("title")) {
            if (!(fields.get("title") instanceof String text) || text.isBlank()) throw new IllegalArgumentException("Invalid title");
            title = text;
        }
        Object description = fields.get("description");
        if (description != null && !(description instanceof String)) throw new IllegalArgumentException("Invalid description");
        TaskStatus status = fields.containsKey("status") ? TaskStatus.valueOf(text(fields.get("status"))) : null;
        TaskPriority priority = fields.containsKey("priority") ? TaskPriority.valueOf(text(fields.get("priority"))) : null;
        LocalDate due = null;
        if (fields.get("dueDate") != null) {
            String value = text(fields.get("dueDate"));
            if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new IllegalArgumentException("Invalid due date");
            due = LocalDate.parse(value);
            if (due.getYear() < 1) throw new IllegalArgumentException("Invalid due date");
        }
        UUID assignee = null;
        if (fields.get("assigneeId") != null) {
            String value = text(fields.get("assigneeId"));
            assignee = UUID.fromString(value);
            if (!assignee.toString().equalsIgnoreCase(value)) throw new IllegalArgumentException("Invalid assignee");
        }
        return new TaskRequest(title, (String) description, status, priority, due, assignee, Set.copyOf(fields.keySet()));
    }
    private static String text(Object value) {
        if (!(value instanceof String text)) throw new IllegalArgumentException("Expected text");
        return text;
    }
}
