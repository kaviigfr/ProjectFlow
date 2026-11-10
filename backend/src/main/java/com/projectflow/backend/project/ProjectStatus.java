package com.projectflow.backend.project;

import com.fasterxml.jackson.annotation.JsonCreator;

public enum ProjectStatus {
    PLANNED, ACTIVE, ON_HOLD, COMPLETED, CANCELLED;

    @JsonCreator
    public static ProjectStatus fromJson(Object value) {
        if (!(value instanceof String text)) throw new IllegalArgumentException("Invalid project status");
        return valueOf(text);
    }
}
