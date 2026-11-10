package com.projectflow.backend.organization;

import java.time.OffsetDateTime;
import java.util.UUID;

/** Organization list view with the current caller's database membership role. */
public record OrganizationSummary(UUID id, String name, String slug, UUID createdBy,
                                  OffsetDateTime createdAt, OffsetDateTime updatedAt, String membershipRole) {
    static OrganizationSummary from(Organization organization, String role) {
        return new OrganizationSummary(organization.id(), organization.name(), organization.slug(),
                organization.createdBy(), organization.createdAt(), organization.updatedAt(), role);
    }
}
