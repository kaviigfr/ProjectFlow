package com.projectflow.backend.pagination;

import java.util.List;

/** totalCount is authoritative for the filtered collection, independent of the cursor. */
public record CollectionPage<T>(List<T> items, String nextCursor, long totalCount) {
    public CollectionPage(Page<T> page,long totalCount){this(page.items(),page.nextCursor(),totalCount);}
    public CollectionPage { items=List.copyOf(items); if(items.size()>50 || totalCount<items.size()) throw new IllegalArgumentException("Invalid collection page"); }
}
