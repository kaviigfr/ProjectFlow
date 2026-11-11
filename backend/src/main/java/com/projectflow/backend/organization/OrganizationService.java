package com.projectflow.backend.organization;

import java.util.*;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.user.UserService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrganizationService {
    private final OrganizationRepository organizations;
    private final UserService users;
    public OrganizationService(OrganizationRepository organizations, UserService users) {
        this.organizations = organizations; this.users = users;
    }
    @Transactional
    public Organization create(UUID user, String name, String slug) {
        users.profile(user);
        Organization organization = organizations.create(user, name.strip(), slug).orElseThrow(() ->
                new ApiException(HttpStatus.CONFLICT, "SLUG_ALREADY_EXISTS", "Organization slug is already in use."));
        organizations.addOwner(organization.id(), user);
        return organization;
    }
    @Transactional(readOnly = true)
    public List<OrganizationSummary> list(UUID user) { return organizations.list(user); }
    @Transactional(readOnly = true)
    public List<OrganizationMember> members(UUID organization, UUID user) {
        get(organization, user);
        return organizations.members(organization);
    }
    @Transactional(readOnly = true)
    public Organization get(UUID id, UUID user) {
        return organizations.findForMember(id, user).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "ORGANIZATION_NOT_FOUND", "Organization not found."));
    }
}
