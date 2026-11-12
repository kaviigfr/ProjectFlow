package com.projectflow.backend.pagination;

import java.util.List;
import java.util.Objects;
import java.util.function.Function;

/** Shared wire fields match collaboration's legacy Page; integration is explicit. */
public record Page<T>(List<T> items, String nextCursor) {
    public Page {
        items = List.copyOf(items);
        if (items.size() > PageRequest.MAX_LIMIT) throw new IllegalArgumentException("Page exceeds maximum size");
        if (nextCursor != null && (items.isEmpty() || !CursorCodec.isCanonicalToken(nextCursor)))
            throw new IllegalArgumentException("Invalid continuation");
    }

    /** Repository must already have applied scope, ordering and LIMIT request.fetchLimit(). */
    public static <T> Page<T> fromFetched(List<T> rows, PageRequest request, Function<T, String> encodeLast) {
        Objects.requireNonNull(request);
        Objects.requireNonNull(encodeLast);
        if (rows.size() > request.fetchLimit()) throw new IllegalArgumentException("Repository result exceeds fetch limit");
        boolean more = rows.size() > request.limit();
        List<T> items = List.copyOf(rows.subList(0, Math.min(rows.size(), request.limit())));
        return new Page<>(items, more ? Objects.requireNonNull(encodeLast.apply(items.getLast())) : null);
    }
}
