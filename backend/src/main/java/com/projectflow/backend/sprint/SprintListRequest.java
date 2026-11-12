package com.projectflow.backend.sprint;

import java.util.*;
import org.springframework.util.MultiValueMap;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.pagination.PageRequest;

public record SprintListRequest(PageRequest page, String cursor, List<String> statuses) {
    public static final List<String> ALL = List.of("ACTIVE","COMPLETED","PLANNED");
    public SprintListRequest { statuses=List.copyOf(statuses); }
    public static SprintListRequest parse(MultiValueMap<String,String> query) {
        try {
            if (!Set.of("limit","cursor","status").containsAll(query.keySet()) || query.values().stream().anyMatch(v->v.size()!=1))
                throw new IllegalArgumentException();
            String raw=query.getFirst("status");
            List<String> statuses=raw==null?ALL:Arrays.asList(raw.split(",",-1));
            if (statuses.isEmpty() || statuses.size()>3 || !ALL.containsAll(statuses) || new HashSet<>(statuses).size()!=statuses.size())
                throw new IllegalArgumentException();
            return new SprintListRequest(PageRequest.parse(query.getFirst("limit")),query.getFirst("cursor"),statuses.stream().sorted().toList());
        } catch (IllegalArgumentException ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_INPUT","Sprint list query is invalid.");
        }
    }
}
