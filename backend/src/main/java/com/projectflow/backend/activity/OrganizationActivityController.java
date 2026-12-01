package com.projectflow.backend.activity;
import java.util.UUID;
import com.projectflow.backend.pagination.CollectionPage;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/activity")
public class OrganizationActivityController {
 private final OrganizationActivityService activity;
 public OrganizationActivityController(OrganizationActivityService activity){this.activity=activity;}
 @GetMapping public CollectionPage<OrganizationActivityService.Event> list(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt,@RequestParam MultiValueMap<String,String> query){return activity.list(organizationId,UUID.fromString(jwt.getSubject()),OrganizationActivityService.Query.parse(query));}
}
