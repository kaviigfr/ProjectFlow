package com.projectflow.backend.project;

import com.projectflow.backend.pagination.*;

import java.util.*;
import com.projectflow.backend.api.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProjectService {
    private final ProjectRepository projects;
    public ProjectService(ProjectRepository projects) { this.projects = projects; }

    private String requireMembership(UUID organization, UUID user, boolean lock) {
        return projects.membershipRole(organization, user, lock).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "ORGANIZATION_NOT_FOUND", "Organization not found."));
    }
    private void requireManager(String role) {
        if (!Set.of("OWNER", "ADMIN").contains(role)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "PROJECT_WRITE_FORBIDDEN",
                    "Organization OWNER or ADMIN access is required to manage projects.");
        }
    }
    private ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "PROJECT_NOT_FOUND", "Project not found.");
    }

    @Transactional
    public Project create(UUID organization, UUID user, CreateProjectRequest request) {
        requireManager(requireMembership(organization, user, true));
        return projects.create(organization, user, request.name().strip(), request.description(),
                request.status() == null ? ProjectStatus.PLANNED : request.status());
    }
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public CollectionPage<Project> list(UUID organization, UUID user, CollectionRequest request) {
        requireMembership(organization, user, false);
        return projects.list(organization,request);
    }
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Project get(UUID organization, UUID project, UUID user) {
        requireMembership(organization, user, false);
        return projects.find(organization, project).orElseThrow(this::notFound);
    }
    @Transactional
    public Project update(UUID organization, UUID project, UUID user, UpdateProjectRequest request) {
        String role = requireMembership(organization, user, true);
        projects.find(organization, project).orElseThrow(this::notFound);
        requireManager(role);
        return projects.update(organization, project, request).orElseThrow(this::notFound);
    }
}
