package com.projectflow.backend.user;

import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/users/me")
public class UserController {
    private final UserService users;
    public UserController(UserService users) { this.users = users; }
    @GetMapping
    public CurrentUser me(@AuthenticationPrincipal Jwt jwt) {
        return new CurrentUser(UUID.fromString(jwt.getSubject()));
    }
    @PostMapping
    public UserProfile provision(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ProvisionRequest request) {
        return users.provision(UUID.fromString(jwt.getSubject()), request.fullName());
    }
    @GetMapping("/profile")
    public UserProfile profile(@AuthenticationPrincipal Jwt jwt) {
        return users.profile(UUID.fromString(jwt.getSubject()));
    }
    @PatchMapping("/profile")
    public UserProfile updateProfile(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ProvisionRequest request) {
        return users.updateDisplayName(UUID.fromString(jwt.getSubject()), request.fullName());
    }
    public record ProvisionRequest(@NotBlank @Size(max = 150) String fullName) {}
    public record CurrentUser(UUID id) {}
}
