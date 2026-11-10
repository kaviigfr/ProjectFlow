package com.projectflow.backend.user;

import java.time.OffsetDateTime;
import java.util.UUID;

public record UserProfile(UUID id, String fullName, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
