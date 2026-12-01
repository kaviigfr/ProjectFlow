package com.projectflow.backend.task;
import java.util.UUID;
import com.projectflow.backend.pagination.CollectionPage;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/tasks/mine")
public class MyTasksController {
    private final MyTasksService tasks;
    public MyTasksController(MyTasksService tasks){this.tasks=tasks;}
    @GetMapping public CollectionPage<MyTasksService.Item> list(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt,@RequestParam MultiValueMap<String,String> query){return tasks.list(organizationId,UUID.fromString(jwt.getSubject()),MyTasksService.Query.parse(query));}
}
