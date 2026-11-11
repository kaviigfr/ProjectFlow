package com.projectflow.backend.organization;

import java.util.UUID;

public record OrganizationMember(UUID id, String fullName, String role) {}
