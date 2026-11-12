package com.projectflow.backend.team;

import com.projectflow.backend.pagination.*;
import org.springframework.util.MultiValueMap;

import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import com.projectflow.backend.organization.OrganizationMember;

@RestController
@RequestMapping("/api/v1")
public class TeamController {
    private final TeamService team;
    public TeamController(TeamService team) { this.team = team; }
    private UUID user(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
    public record InviteRequest(@NotBlank @Email @Size(max = 254) @Pattern(regexp = "[^\\s@]+@[^\\s@]+\\.[^\\s@]+") String email,
                               @NotNull @Pattern(regexp = "ADMIN|MEMBER") String role) {}
    public record RoleRequest(@NotNull @Pattern(regexp = "OWNER|ADMIN|MEMBER") String role) {}
    // Never stringify this request (including in request-body diagnostics).
    public record AcceptRequest(@NotNull @Pattern(regexp = "[A-Za-z0-9_-]{43}") String token) {
        @Override public String toString() { return "AcceptRequest[redacted]"; }
    }
    @GetMapping("/organizations/{organizationId}/invitations")
    public CollectionPage<TeamService.Invitation> list(@PathVariable UUID organizationId, @AuthenticationPrincipal Jwt jwt,@RequestParam MultiValueMap<String,String> query) {
        return team.invitations(organizationId, user(jwt),CollectionRequest.parse(query,false));
    }
    @PostMapping("/organizations/{organizationId}/invitations")
    public ResponseEntity<TeamService.Created> invite(@PathVariable UUID organizationId, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody InviteRequest input) {
        return ResponseEntity.status(201).header("Cache-Control", "private, no-store").body(team.invite(organizationId, user(jwt), input.email(), input.role()));
    }
    @DeleteMapping("/organizations/{organizationId}/invitations/{invitationId}")
    public ResponseEntity<Void> revoke(@PathVariable UUID organizationId, @PathVariable UUID invitationId, @AuthenticationPrincipal Jwt jwt) {
        team.revoke(organizationId, invitationId, user(jwt)); return ResponseEntity.noContent().build();
    }
    @PatchMapping("/organizations/{organizationId}/members/{memberId}")
    public OrganizationMember role(@PathVariable UUID organizationId, @PathVariable UUID memberId, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody RoleRequest input) {
        return team.changeRole(organizationId, memberId, user(jwt), input.role());
    }
    @DeleteMapping("/organizations/{organizationId}/members/{memberId}")
    public ResponseEntity<Void> remove(@PathVariable UUID organizationId, @PathVariable UUID memberId, @AuthenticationPrincipal Jwt jwt) {
        team.remove(organizationId, memberId, user(jwt)); return ResponseEntity.noContent().build();
    }
    @PostMapping("/invitations/accept")
    public TeamService.Accepted accept(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody AcceptRequest input) {
        return team.accept(input.token(), user(jwt));
    }
}
