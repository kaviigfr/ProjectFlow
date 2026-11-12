package com.projectflow.backend.task;

import java.net.URI;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/projects/{projectId}/tasks")
public class TaskController {
    private final TaskService tasks;
    public TaskController(TaskService tasks) { this.tasks = tasks; }
    @PostMapping
    public ResponseEntity<Task> create(@PathVariable UUID organizationId, @PathVariable UUID projectId,
            @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody TaskRequest request) {
        Task task = tasks.create(organizationId, projectId, UUID.fromString(jwt.getSubject()), request);
        return ResponseEntity.created(URI.create("/api/v1/organizations/" + organizationId + "/projects/" + projectId + "/tasks/" + task.id())).body(task);
    }
    @GetMapping
    public TaskService.Listing list(@PathVariable UUID organizationId, @PathVariable UUID projectId, @AuthenticationPrincipal Jwt jwt,
                                    @RequestParam org.springframework.util.MultiValueMap<String,String> query) {
        return tasks.listPage(organizationId, projectId, UUID.fromString(jwt.getSubject()),TaskListRequest.parse(query,false),false);
    }
    @GetMapping("/{taskId}")
    public Task get(@PathVariable UUID organizationId, @PathVariable UUID projectId, @PathVariable UUID taskId, @AuthenticationPrincipal Jwt jwt) {
        return tasks.get(organizationId, projectId, taskId, UUID.fromString(jwt.getSubject()));
    }
    @PatchMapping("/{taskId}")
    public Task update(@PathVariable UUID organizationId, @PathVariable UUID projectId, @PathVariable UUID taskId,
            @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody TaskRequest request) {
        return tasks.update(organizationId, projectId, taskId, UUID.fromString(jwt.getSubject()), request);
    }
}
