package com.projectflow.backend.organization;

import java.net.URI;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/organizations")
public class OrganizationController {
    private final OrganizationService organizations;
    public OrganizationController(OrganizationService organizations) { this.organizations = organizations; }
    @PostMapping
    public ResponseEntity<Organization> create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateRequest request) {
        var organization = organizations.create(UUID.fromString(jwt.getSubject()), request.name(), request.slug());
        return ResponseEntity.created(URI.create("/api/v1/organizations/" + organization.id())).body(organization);
    }
    @GetMapping
    public List<OrganizationSummary> list(@AuthenticationPrincipal Jwt jwt) {
        return organizations.list(UUID.fromString(jwt.getSubject()));
    }
    @GetMapping("/{organizationId}/members")
    public List<OrganizationMember> members(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID organizationId) {
        return organizations.members(organizationId, UUID.fromString(jwt.getSubject()));
    }
    @GetMapping("/{organizationId}")
    public Organization get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID organizationId) {
        return organizations.get(organizationId, UUID.fromString(jwt.getSubject()));
    }
    public record CreateRequest(@NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 100) @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") String slug) {}
}
