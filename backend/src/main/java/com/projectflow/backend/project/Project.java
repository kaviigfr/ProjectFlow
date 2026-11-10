package com.projectflow.backend.project;

import java.time.OffsetDateTime;
import java.util.UUID;

public record Project(UUID id, UUID organizationId, String name, String description, ProjectStatus status,
                      UUID createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
