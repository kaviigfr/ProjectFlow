package com.projectflow.backend.pagination;

import java.util.*;
import org.springframework.util.MultiValueMap;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;

/** Strict shared query contract; search is opt-in and part of cursor scope. */
public record CollectionRequest(PageRequest page, String cursor, String query) {
    public static CollectionRequest parse(MultiValueMap<String,String> values, boolean searchable) {
        var allowed = searchable ? Set.of("limit", "cursor", "q") : Set.of("limit", "cursor");
        if (values.entrySet().stream().anyMatch(e -> !allowed.contains(e.getKey()) || e.getValue().size()!=1))
            throw invalid();
        String q=values.getFirst("q");
        if(q!=null && (q.length()>100 || q.codePoints().anyMatch(Character::isISOControl))) throw invalid();
        q=q==null?"":q.strip().replaceAll("[\\p{Z}\\s]+", " ").toLowerCase(Locale.ROOT);
        String cursor=values.getFirst("cursor");
        if(cursor!=null && !CursorCodec.isCanonicalToken(cursor)) throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_CURSOR","Pagination cursor is invalid for this request.");
        return new CollectionRequest(PageRequest.parse(values.getFirst("limit")),cursor,q);
    }
    private static ApiException invalid(){return new ApiException(HttpStatus.BAD_REQUEST,"INVALID_INPUT","Invalid pagination parameters.");}
}
