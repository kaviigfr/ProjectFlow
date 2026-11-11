package com.projectflow.backend.task;

import java.time.*;
import java.util.UUID;

public record Task(UUID id, UUID organizationId, UUID projectId, String title, String description,
                   TaskStatus status, TaskPriority priority, LocalDate dueDate, UUID assigneeId,
                   UUID createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt, UUID sprintId, Integer storyPoints) {}
