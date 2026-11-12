package com.projectflow.backend.organization;

import com.projectflow.backend.pagination.*;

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
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public CollectionPage<OrganizationSummary> list(UUID user, CollectionRequest request) { return organizations.list(user,request); }
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public OrganizationRepository.Members members(UUID organization, UUID user, CollectionRequest request) {
        get(organization, user);
        return organizations.members(organization,request);
    }
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public OrganizationMember member(UUID organization,UUID user,UUID id) {
        get(organization,user);
        return organizations.member(organization,id).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"MEMBER_NOT_FOUND","Member not found."));
    }
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public OrganizationSummary summary(UUID id,UUID user) {
        var organization=get(id,user);
        return OrganizationSummary.from(organization,organizations.member(id,user).orElseThrow().role());
    }
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Organization get(UUID id, UUID user) {
        return organizations.findForMember(id, user).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "ORGANIZATION_NOT_FOUND", "Organization not found."));
    }
}
