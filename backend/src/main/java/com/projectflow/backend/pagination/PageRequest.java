package com.projectflow.backend.pagination;

import com.projectflow.backend.api.ApiException;
import org.springframework.http.HttpStatus;

/** Parse the raw query value so whitespace, signs, fractions and overflow fail uniformly. */
public record PageRequest(int limit) {
    public static final int DEFAULT_LIMIT = 20;
    public static final int MAX_LIMIT = 50;

    public PageRequest {
        if (limit < 1 || limit > MAX_LIMIT) throw invalid();
    }

    public static PageRequest parse(String rawLimit) {
        if (rawLimit == null) return new PageRequest(DEFAULT_LIMIT);
        if (!rawLimit.matches("[1-9][0-9]?")) throw invalid();
        return new PageRequest(Integer.parseInt(rawLimit));
    }

    public int fetchLimit() { return limit + 1; }

    private static ApiException invalid() {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_INPUT", "Limit must be between 1 and 50.");
    }
}
