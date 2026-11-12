package com.projectflow.backend.task;

import java.util.*;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.project.ProjectRepository;
import com.projectflow.backend.pagination.CursorCodec;
import com.projectflow.backend.pagination.CursorScope;
import com.projectflow.backend.pagination.Page;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;

@Service
public class TaskService {
    private final TaskRepository tasks;
    private final ProjectRepository projects;
    private final com.projectflow.backend.collaboration.CollaborationService collaboration;
    public TaskService(TaskRepository tasks, ProjectRepository projects, com.projectflow.backend.collaboration.CollaborationService collaboration) {
        this.tasks = tasks; this.projects = projects; this.collaboration = collaboration;
    }
    private ApiException missing(String kind) { return new ApiException(HttpStatus.NOT_FOUND, kind + "_NOT_FOUND", "Resource not found."); }
    private ApiException forbidden() { return new ApiException(HttpStatus.FORBIDDEN, "TASK_WRITE_FORBIDDEN", "You do not have permission to change this task."); }
    private boolean manager(String role) { return Set.of("OWNER", "ADMIN").contains(role); }
    private String scope(UUID organization, UUID project, UUID user, boolean lock) {
        String role = projects.membershipRole(organization, user, lock).orElseThrow(() -> missing("ORGANIZATION"));
        projects.find(organization, project).orElseThrow(() -> missing("PROJECT"));
        return role;
    }
    private void assignee(UUID organization, TaskRequest request) {
        if (request.assigneeId() != null && projects.membershipRole(organization, request.assigneeId(), true).isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_ASSIGNEE", "Assignee must be a current organization member.");
        }
    }
    @Transactional
    public Task create(UUID organization, UUID project, UUID user, TaskRequest request) {
        if (!manager(scope(organization, project, user, true))) throw forbidden();
        if (request.title() == null) throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_INPUT", "A task title is required.");
        assignee(organization, request);
        Task created = tasks.create(organization, project, user, request);
        collaboration.taskChanged(null, created, user);
        return created;
    }
    public record Listing(UUID organizationId, UUID projectId, String sprint, UUID appliedSprintId, TaskStatus status,
                          List<Task> items, String nextCursor, Map<TaskStatus,Long> counts) {}
    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Listing listPage(UUID org, UUID project, UUID user, TaskListRequest input, boolean backlog) {
        scope(org,project,user,false);
        String resolved=input.sprint(); UUID applied=null;
        if (resolved.equals("active")) {
            applied=tasks.activeSprint(org,project).orElse(null);
            resolved=applied==null?"none":applied.toString();
        } else if (!Set.of("all","backlog").contains(resolved)) {
            applied=tasks.sprint(org,project,UUID.fromString(resolved)).orElseThrow(()->missing("SPRINT"));
        }
        var context=Map.of("organizationId",org.toString(),"projectId",project.toString(),
                "sprint",input.sprint(),"resolvedSprint",resolved,"status",input.status()==null?"all":input.status().name());
        var cursorScope=new CursorScope(backlog?"backlog":"tasks",
                CursorScope.Order.CREATED_ASC,context);
        var position=(CursorCodec.TimestampPosition)
                CursorCodec.decode(input.cursor(),cursorScope);
        var rows=tasks.page(org,project,resolved,input.status(),position,input.page().fetchLimit());
        var page=Page.fromFetched(rows,input.page(),task->
                CursorCodec.encode(cursorScope,
                        new CursorCodec.TimestampPosition(task.createdAt(),task.id())));
        return new Listing(org,project,input.sprint(),applied,input.status(),page.items(),page.nextCursor(),tasks.counts(org,project,resolved,input.status()));
    }
    @Transactional(readOnly = true)
    public Task get(UUID organization, UUID project, UUID task, UUID user) {
        scope(organization, project, user, false);
        return tasks.find(organization, project, task, false).orElseThrow(() -> missing("TASK"));
    }
    @Transactional
    public Task update(UUID organization, UUID project, UUID task, UUID user, TaskRequest request) {
        String role = scope(organization, project, user, true);
        // Lock before evaluating assignment so a concurrent reassignment cannot race MEMBER authorization.
        Task existing = tasks.find(organization, project, task, true).orElseThrow(() -> missing("TASK"));
        if (!manager(role) && !(user.equals(existing.assigneeId()) && request.provided().equals(Set.of("status")))) throw forbidden();
        assignee(organization, request);
        Task updated = tasks.update(organization, project, task, request);
        collaboration.taskChanged(existing, updated, user);
        return updated;
    }
}
