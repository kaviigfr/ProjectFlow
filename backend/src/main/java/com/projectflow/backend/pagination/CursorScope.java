package com.projectflow.backend.pagination;

import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

/** Server-built canonical context: include all tenant, parent, recipient and normalized filter IDs. */
public record CursorScope(String resource, Order order, Map<String, String> context) {
    public enum Order {
        CREATED_ASC(0), CREATED_DESC(1), NAME_ASC(2);
        private final int wireCode;
        Order(int wireCode) { this.wireCode = wireCode; }
        public int wireCode() { return wireCode; }
    }

    public CursorScope {
        Objects.requireNonNull(order);
        if (resource == null || !resource.matches("[a-z][a-z0-9_-]{0,63}"))
            throw new IllegalArgumentException("Invalid cursor resource");
        if (context == null || context.isEmpty() || context.size() > 16)
            throw new IllegalArgumentException("Invalid cursor context");
        var copy = new TreeMap<String, String>();
        context.forEach((key, value) -> {
            if (key == null || !key.matches("[a-z][a-zA-Z0-9_-]{0,31}") || value == null || value.length() > 512)
                throw new IllegalArgumentException("Invalid cursor context");
            copy.put(key, value);
        });
        context = java.util.Collections.unmodifiableMap(copy);
    }
}
