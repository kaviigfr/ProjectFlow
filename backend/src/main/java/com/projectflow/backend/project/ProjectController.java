package com.projectflow.backend.project;

import com.projectflow.backend.pagination.*;
import org.springframework.util.MultiValueMap;

import java.net.URI;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/projects")
public class ProjectController {
    private final ProjectService projects;
    public ProjectController(ProjectService projects) { this.projects = projects; }

    @PostMapping
    public ResponseEntity<Project> create(@PathVariable UUID organizationId, @AuthenticationPrincipal Jwt jwt,
                                          @Valid @RequestBody CreateProjectRequest request) {
        var project = projects.create(organizationId, UUID.fromString(jwt.getSubject()), request);
        return ResponseEntity.created(URI.create("/api/v1/organizations/" + organizationId + "/projects/" + project.id()))
                .body(project);
    }
    @GetMapping
    public CollectionPage<Project> list(@PathVariable UUID organizationId, @AuthenticationPrincipal Jwt jwt,@RequestParam MultiValueMap<String,String> query) {
        return projects.list(organizationId, UUID.fromString(jwt.getSubject()),CollectionRequest.parse(query,false));
    }
    @GetMapping("/{projectId}")
    public Project get(@PathVariable UUID organizationId, @PathVariable UUID projectId, @AuthenticationPrincipal Jwt jwt) {
        return projects.get(organizationId, projectId, UUID.fromString(jwt.getSubject()));
    }
    @PatchMapping("/{projectId}")
    public Project update(@PathVariable UUID organizationId, @PathVariable UUID projectId, @AuthenticationPrincipal Jwt jwt,
                          @Valid @RequestBody UpdateProjectRequest request) {
        return projects.update(organizationId, projectId, UUID.fromString(jwt.getSubject()), request);
    }
}
