package com.projectflow.backend.task;

import java.util.*;
import org.springframework.util.MultiValueMap;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.pagination.PageRequest;

/** Strict query allowlist, shared by task and backlog GETs only. */
public record TaskListRequest(PageRequest page, String cursor, TaskStatus status, String sprint) {
    public static TaskListRequest parse(MultiValueMap<String,String> query, boolean backlog) {
        try {
            var keys=backlog?Set.of("limit","cursor","status"):Set.of("limit","cursor","status","sprint");
            if (!keys.containsAll(query.keySet()) || query.values().stream().anyMatch(v->v.size()!=1)) throw new IllegalArgumentException();
            String status=query.getFirst("status"), sprint=backlog?"backlog":query.getFirst("sprint");
            if (sprint==null) sprint="all";
            if (!Set.of("all","backlog","active").contains(sprint)) {
                if (!UUID.fromString(sprint).toString().equalsIgnoreCase(sprint)) throw new IllegalArgumentException();
                sprint=UUID.fromString(sprint).toString();
            }
            return new TaskListRequest(PageRequest.parse(query.getFirst("limit")),query.getFirst("cursor"),status==null?null:TaskStatus.valueOf(status),sprint);
        } catch (IllegalArgumentException ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_INPUT","Task list query is invalid.");
        }
    }
}
