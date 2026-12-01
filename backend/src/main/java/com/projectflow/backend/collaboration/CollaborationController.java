package com.projectflow.backend.collaboration;

import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}")
public class CollaborationController {
    private final CollaborationService collaboration;
    public CollaborationController(CollaborationService collaboration) { this.collaboration=collaboration; }
    private UUID user(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
    public record NewComment(@NotBlank @Size(max=5000) String body, @NotNull UUID requestId) {
        @Override public String toString() { return "NewComment[redacted]"; }
    }
    public record EditComment(@NotBlank @Size(max=5000) String body, @Min(1) int version) {
        @Override public String toString() { return "EditComment[redacted]"; }
    }
    @GetMapping("/projects/{projectId}/tasks/{taskId}/activity")
    public CollaborationService.Page<CollaborationService.Activity> activity(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID taskId,@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="20") int limit,@RequestParam(required=false) String before) {
        return collaboration.activity(organizationId,projectId,taskId,user(jwt),limit,before);
    }
    @GetMapping("/projects/{projectId}/tasks/{taskId}/comments")
    public CollaborationService.Page<CollaborationService.Comment> comments(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID taskId,@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="20") int limit,@RequestParam(required=false) String before) {
        return collaboration.comments(organizationId,projectId,taskId,user(jwt),limit,before);
    }
    @PostMapping("/projects/{projectId}/tasks/{taskId}/comments")
    public ResponseEntity<CollaborationService.Comment> create(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID taskId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody NewComment input) {
        return ResponseEntity.status(201).body(collaboration.createComment(organizationId,projectId,taskId,user(jwt),input.body(),input.requestId()));
    }
    @PatchMapping("/projects/{projectId}/tasks/{taskId}/comments/{commentId}")
    public CollaborationService.Comment edit(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID taskId,@PathVariable UUID commentId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody EditComment input) {
        return collaboration.editComment(organizationId,projectId,taskId,commentId,user(jwt),input.body(),input.version());
    }
    @DeleteMapping("/projects/{projectId}/tasks/{taskId}/comments/{commentId}")
    public ResponseEntity<Void> delete(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID taskId,@PathVariable UUID commentId,@AuthenticationPrincipal Jwt jwt,@RequestParam int version) {
        if (version<1) throw new com.projectflow.backend.api.ApiException(org.springframework.http.HttpStatus.BAD_REQUEST,"INVALID_INPUT","Invalid version.");
        collaboration.deleteComment(organizationId,projectId,taskId,commentId,user(jwt),version); return ResponseEntity.noContent().build();
    }
    @GetMapping("/notifications")
    public CollaborationService.Page<CollaborationService.Notification> notifications(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="20") int limit,@RequestParam(required=false) String before) { return collaboration.notifications(organizationId,user(jwt),limit,before); }
    @GetMapping("/notifications/unread-count")
    public CollaborationService.Unread unread(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt) { return collaboration.unread(organizationId,user(jwt)); }
    @PatchMapping("/notifications/{notificationId}/read")
    public ResponseEntity<Void> read(@PathVariable UUID organizationId,@PathVariable UUID notificationId,@AuthenticationPrincipal Jwt jwt) { collaboration.read(organizationId,notificationId,user(jwt)); return ResponseEntity.noContent().build(); }
    @PatchMapping("/notifications/read-all")
    public ResponseEntity<Void> readAll(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt) { collaboration.readAll(organizationId,user(jwt)); return ResponseEntity.noContent().build(); }

}
