package com.projectflow.backend.sprint;

import com.projectflow.backend.pagination.*;
import org.springframework.util.MultiValueMap;

import java.time.LocalDate;
import java.util.*;
import com.fasterxml.jackson.annotation.JsonCreator;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import com.projectflow.backend.task.Task;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/projects/{projectId}")
public class SprintController {
    private final SprintService sprints;
    private final com.projectflow.backend.task.TaskService tasks;
    public SprintController(SprintService sprints,com.projectflow.backend.task.TaskService tasks) { this.sprints=sprints; this.tasks=tasks; }
    private UUID user(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
    public record Create(@NotBlank @Size(max=150) String name,@Size(max=2000) String goal,@NotNull LocalDate startDate,@NotNull LocalDate endDate) { @Override public String toString(){return "SprintCreate[redacted]";} }
    public record Complete(@Pattern(regexp="BACKLOG|SPRINT|NONE") String unfinishedAction,UUID destinationSprintId) {}
    public record Edit(Map<String,Object> fields) {
        @JsonCreator(mode=JsonCreator.Mode.DELEGATING) public static Edit from(Map<String,Object> fields) {
            if (fields==null || fields.isEmpty() || !Set.of("name","goal","startDate","endDate").containsAll(fields.keySet())) throw new IllegalArgumentException();
            for (var entry:fields.entrySet()) {
                if (entry.getKey().equals("goal") && entry.getValue()==null) continue;
                if (!(entry.getValue() instanceof String text)) throw new IllegalArgumentException();
                if (entry.getKey().endsWith("Date")) { if (!text.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new IllegalArgumentException(); LocalDate.parse(text); }
            }
            return new Edit(Collections.unmodifiableMap(new HashMap<>(fields)));
        }
        @Override public String toString(){return "SprintEdit[redacted]";}
    }
    public record Planning(Map<String,Object> fields) {
        @JsonCreator(mode=JsonCreator.Mode.DELEGATING) public static Planning from(Map<String,Object> fields) {
            if(fields==null || fields.isEmpty() || !Set.of("sprintId","storyPoints").containsAll(fields.keySet()))throw new IllegalArgumentException();
            Object id=fields.get("sprintId"),points=fields.get("storyPoints");
            if(id!=null && (!(id instanceof String text) || !UUID.fromString(text).toString().equalsIgnoreCase(text)))throw new IllegalArgumentException();
            if(points!=null && (!(points instanceof Integer number) || !Set.of(1,2,3,5,8,13,21).contains(number)))throw new IllegalArgumentException();
            return new Planning(Collections.unmodifiableMap(new HashMap<>(fields)));
        }
    }
    @GetMapping("/sprints") public SprintService.Listing list(@PathVariable UUID organizationId,@PathVariable UUID projectId,@AuthenticationPrincipal Jwt jwt,@RequestParam org.springframework.util.MultiValueMap<String,String> query){return sprints.list(organizationId,projectId,user(jwt),SprintListRequest.parse(query));}
    @PostMapping("/sprints") public ResponseEntity<SprintService.Sprint> create(@PathVariable UUID organizationId,@PathVariable UUID projectId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Create input){var created=sprints.create(organizationId,projectId,user(jwt),input.name(),input.goal(),input.startDate(),input.endDate());return ResponseEntity.created(java.net.URI.create("/api/v1/organizations/"+organizationId+"/projects/"+projectId+"/sprints/"+created.id())).body(created);}
    @GetMapping("/sprints/{sprintId}") public SprintService.Sprint get(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID sprintId,@AuthenticationPrincipal Jwt jwt){return sprints.get(organizationId,projectId,sprintId,user(jwt));}
    @PatchMapping("/sprints/{sprintId}") public SprintService.Sprint edit(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID sprintId,@AuthenticationPrincipal Jwt jwt,@RequestBody Edit input){return sprints.edit(organizationId,projectId,sprintId,user(jwt),input);}
    @PostMapping("/sprints/{sprintId}/start") public SprintService.Sprint start(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID sprintId,@AuthenticationPrincipal Jwt jwt){return sprints.start(organizationId,projectId,sprintId,user(jwt));}
    @PostMapping("/sprints/{sprintId}/complete") public SprintService.Sprint complete(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID sprintId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Complete input){return sprints.complete(organizationId,projectId,sprintId,user(jwt),input.unfinishedAction(),input.destinationSprintId());}
    @GetMapping("/sprints/{sprintId}/progress") public SprintService.Progress progress(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID sprintId,@AuthenticationPrincipal Jwt jwt){return sprints.get(organizationId,projectId,sprintId,user(jwt)).progress();}
    @GetMapping("/sprints/{sprintId}/history") public CollectionPage<SprintService.History> history(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID sprintId,@AuthenticationPrincipal Jwt jwt,@RequestParam MultiValueMap<String,String> query){return sprints.history(organizationId,projectId,sprintId,user(jwt),CollectionRequest.parse(query,false));}
    @GetMapping("/backlog") public com.projectflow.backend.task.TaskService.Listing backlog(@PathVariable UUID organizationId,@PathVariable UUID projectId,@AuthenticationPrincipal Jwt jwt,@RequestParam org.springframework.util.MultiValueMap<String,String> query){return tasks.listPage(organizationId,projectId,user(jwt),com.projectflow.backend.task.TaskListRequest.parse(query,true),true);}
    @PatchMapping("/tasks/{taskId}/planning") public Task plan(@PathVariable UUID organizationId,@PathVariable UUID projectId,@PathVariable UUID taskId,@AuthenticationPrincipal Jwt jwt,@RequestBody Planning input){return sprints.plan(organizationId,projectId,taskId,user(jwt),input);}
}
