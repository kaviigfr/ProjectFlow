package com.projectflow.backend.organization;

import java.time.OffsetDateTime;
import java.util.UUID;

public record Organization(UUID id, String name, String slug, UUID createdBy,
                           OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
