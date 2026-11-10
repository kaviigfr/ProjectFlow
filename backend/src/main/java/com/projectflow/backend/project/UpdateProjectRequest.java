package com.projectflow.backend.project;

import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.annotation.JsonCreator;
import jakarta.validation.constraints.Size;

/** Presence-aware PATCH DTO: absent description preserves it; explicit null clears it. */
public final class UpdateProjectRequest {
    @Size(max = 150)
    private final String name;
    @Size(max = 5000)
    private final String description;
    private final ProjectStatus status;
    private final boolean descriptionProvided;

    private UpdateProjectRequest(String name, String description, ProjectStatus status, boolean descriptionProvided) {
        this.name = name; this.description = description; this.status = status;
        this.descriptionProvided = descriptionProvided;
    }

    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static UpdateProjectRequest fromJson(Map<String, Object> fields) {
        if (fields == null || fields.isEmpty() || !Set.of("name", "description", "status").containsAll(fields.keySet())) {
            throw new IllegalArgumentException("Invalid project update fields");
        }
        String name = null;
        if (fields.containsKey("name")) {
            if (!(fields.get("name") instanceof String text) || text.isBlank()) {
                throw new IllegalArgumentException("Invalid project name");
            }
            name = text;
        }
        Object description = fields.get("description");
        if (description != null && !(description instanceof String)) {
            throw new IllegalArgumentException("Invalid project description");
        }
        ProjectStatus status = fields.containsKey("status") ? ProjectStatus.fromJson(fields.get("status")) : null;
        return new UpdateProjectRequest(name, (String) description, status, fields.containsKey("description"));
    }

    public String name() { return name; }
    public String description() { return description; }
    public ProjectStatus status() { return status; }
    public boolean descriptionProvided() { return descriptionProvided; }
}
