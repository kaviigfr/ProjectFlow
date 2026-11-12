package com.projectflow.backend.analytics;

import com.projectflow.backend.pagination.*;
import org.springframework.util.MultiValueMap;

import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/projects/{projectId}/analytics")
public class AnalyticsController {
    private final AnalyticsService analytics;
    public AnalyticsController(AnalyticsService analytics) { this.analytics=analytics; }
    @GetMapping("/overview") public ResponseEntity<AnalyticsService.Overview> overview(@PathVariable UUID organizationId,@PathVariable UUID projectId,@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(analytics.overview(organizationId,projectId,UUID.fromString(jwt.getSubject())));
    }
    @GetMapping("/sprints") public ResponseEntity<AnalyticsService.Sprints> sprints(@PathVariable UUID organizationId,@PathVariable UUID projectId,@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(analytics.sprints(organizationId,projectId,UUID.fromString(jwt.getSubject())));
    }
    @GetMapping("/workload") public ResponseEntity<AnalyticsService.Workload> workload(@PathVariable UUID organizationId,@PathVariable UUID projectId,@AuthenticationPrincipal Jwt jwt,@RequestParam MultiValueMap<String,String> query) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(analytics.workload(organizationId,projectId,UUID.fromString(jwt.getSubject()),CollectionRequest.parse(query,false)));
    }
}
