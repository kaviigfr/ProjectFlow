package com.projectflow.backend.project;

import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.annotation.JsonCreator;
import jakarta.validation.constraints.*;

public record CreateProjectRequest(@NotBlank @Size(max = 150) String name,
                                   @Size(max = 5000) String description, ProjectStatus status) {
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static CreateProjectRequest fromJson(Map<String, Object> fields) {
        if (fields == null || !Set.of("name", "description", "status").containsAll(fields.keySet())
                || !(fields.get("name") instanceof String name)) {
            throw new IllegalArgumentException("Invalid project fields");
        }
        Object description = fields.get("description");
        if (description != null && !(description instanceof String)) {
            throw new IllegalArgumentException("Invalid project description");
        }
        ProjectStatus status = fields.containsKey("status") ? ProjectStatus.fromJson(fields.get("status")) : ProjectStatus.PLANNED;
        return new CreateProjectRequest(name, (String) description, status);
    }
}
