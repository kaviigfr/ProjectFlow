package com.projectflow.backend;

import java.time.*;
import java.util.*;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.pagination.*;
import static org.junit.jupiter.api.Assertions.*;

class PaginationTests {
    private final UUID id = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private final CursorScope scope = new CursorScope("tasks", CursorScope.Order.CREATED_ASC,
            Map.of("organizationId", "org-a", "projectId", "project-a", "status", "TODO"));
    private final CursorCodec.TimestampPosition position = new CursorCodec.TimestampPosition(
            OffsetDateTime.parse("2026-11-12T08:00:00.123456+05:30"), id);
    private void invalidCursor(String token, CursorScope expected) {
        var error = assertThrows(ApiException.class, () -> CursorCodec.decode(token, expected));
        assertEquals(HttpStatus.BAD_REQUEST, error.status); assertEquals("INVALID_CURSOR", error.code);
        assertEquals("Pagination cursor is invalid for this request.", error.getMessage());
    }
    private byte[] bytes(String token) { return Base64.getUrlDecoder().decode(token); }
    private String token(byte[] bytes) { return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }

    @Test void limitsHaveSafeDefaultsAndFetchOneExtra() {
        assertEquals(20, PageRequest.parse(null).limit());
        for (int n=1;n<=50;n++) {
            var request = PageRequest.parse(Integer.toString(n));
            assertEquals(n, request.limit()); assertEquals(n+1, request.fetchLimit());
        }
    }
    @Test void invalidLimitsAreControlledBadRequests() {
        for (String raw : new String[]{"", "0", "-1", "51", "100", "999999999999999999", "1.5", "NaN", " 20", "20 ", "+20", "01", "2e1", "２０"}) {
            var error=assertThrows(ApiException.class, () -> PageRequest.parse(raw));
            assertEquals(HttpStatus.BAD_REQUEST,error.status); assertEquals("INVALID_INPUT",error.code);
        }
        assertThrows(ApiException.class,()->new PageRequest(0));
        assertThrows(ApiException.class,()->new PageRequest(51));
    }
    @Test void timestampRoundTripPreservesDatabasePrecisionAndUuid() {
        String token=CursorCodec.encode(scope,position);
        assertTrue(token.length()<=CursorCodec.MAX_CURSOR_LENGTH);
        assertFalse(token.contains("=")); assertEquals(position,CursorCodec.decode(token,scope));
        assertEquals(123456000,((CursorCodec.TimestampPosition)CursorCodec.decode(token,scope)).at().getNano());
        assertEquals(ZoneOffset.UTC,position.at().getOffset());
        assertNull(CursorCodec.decode(null,scope));
        var other=new CursorCodec.TimestampPosition(position.at(),UUID.randomUUID());
        assertNotEquals(token,CursorCodec.encode(scope,other));
        assertThrows(IllegalArgumentException.class,()->new CursorCodec.TimestampPosition(position.at().plusNanos(1),id));
    }
    @Test void alphabeticalBoundariesAreLosslessAndOrderingSpecific() {
        var names=new CursorScope("members",CursorScope.Order.NAME_ASC,Map.of("organizationId","org-a"));
        for (String name:List.of("", "Zoë | A", "漢字", "😀".repeat(75))) {
            var value=new CursorCodec.NamePosition(name,id);
            assertEquals(value,CursorCodec.decode(CursorCodec.encode(names,value),names));
        }
        assertThrows(IllegalArgumentException.class,()->new CursorCodec.NamePosition("a".repeat(151),id));
        assertThrows(IllegalArgumentException.class,()->new CursorCodec.NamePosition("\ud800",id));
        assertThrows(IllegalArgumentException.class,()->CursorCodec.encode(names,position));
        assertThrows(IllegalArgumentException.class,()->CursorCodec.encode(scope,new CursorCodec.NamePosition("A",id)));
    }
    @Test void everyScopeDimensionAndOrderMustMatch() {
        String token=CursorCodec.encode(scope,position);
        for (String key:scope.context().keySet()) {
            var changed=new HashMap<>(scope.context()); changed.put(key,"different");
            invalidCursor(token,new CursorScope(scope.resource(),scope.order(),changed));
        }
        invalidCursor(token,new CursorScope("backlog",scope.order(),scope.context()));
        invalidCursor(token,new CursorScope("tasks",CursorScope.Order.CREATED_DESC,scope.context()));
        var added=new HashMap<>(scope.context());added.put("recipientId","someone");
        invalidCursor(token,new CursorScope("tasks",scope.order(),added));
    }
    @Test void canonicalScopeIsIndependentOfMapInsertionOrderAndImmutable() {
        var values=new LinkedHashMap<String,String>();values.put("status","TODO");values.put("projectId","project-a");values.put("organizationId","org-a");
        var same=new CursorScope("tasks",scope.order(),values);
        assertEquals(CursorCodec.encode(scope,position),CursorCodec.encode(same,position));
        values.put("status","DONE");assertEquals("TODO",same.context().get("status"));
        assertThrows(UnsupportedOperationException.class,()->same.context().put("x","y"));
        assertThrows(IllegalArgumentException.class,()->new CursorScope("../tasks",scope.order(),scope.context()));
        assertThrows(IllegalArgumentException.class,()->new CursorScope("tasks",scope.order(),Map.of()));
        assertThrows(IllegalArgumentException.class,()->new CursorScope("tasks",scope.order(),Map.of("filter","x".repeat(513))));
    }
    @Test void malformedNoncanonicalAndOversizedCursorsAreRejected() {
        String valid=CursorCodec.encode(scope,position);
        for (String bad:new String[]{"", " ", "not-a-cursor", valid+"=", valid+"\n", "!", "A", "a".repeat(1025)}) invalidCursor(bad,scope);
        byte[] data=bytes(valid);
        for(int n=0;n<data.length;n++) invalidCursor(token(Arrays.copyOf(data,n)),scope);
        invalidCursor(token(Arrays.copyOf(data,data.length+1)),scope);
        byte[] version=data.clone();version[0]=2;invalidCursor(token(version),scope);
        byte[] order=data.clone();order[1]=99;invalidCursor(token(order),scope);
        byte[] changed=data.clone();changed[2]^=1;invalidCursor(token(changed),scope);
        byte[] nanos=data.clone();Arrays.fill(nanos,42,46,(byte)0xff);invalidCursor(token(nanos),scope);
        // Canonical URL encoding rejects alternate unused trailing bits.
        assertEquals(3,valid.length()%4);
        String alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        int last=alphabet.indexOf(valid.charAt(valid.length()-1));
        invalidCursor(valid.substring(0,valid.length()-1)+alphabet.charAt(last+1),scope);
    }
    @Test void invalidUtf8AndNameLengthsAreRejectedOnDecode() {
        var names=new CursorScope("members",CursorScope.Order.NAME_ASC,Map.of("organizationId","org-a"));
        byte[] data=bytes(CursorCodec.encode(names,new CursorCodec.NamePosition("A",id)));
        byte[] invalid=data.clone();invalid[36]=(byte)0xff;invalidCursor(token(invalid),names);
        byte[] length=data.clone();length[34]=127;length[35]=127;invalidCursor(token(length),names);
    }
    @Test void pagesUseLastReturnedRowNotLookaheadAndDoNotMutateInput() {
        var request=new PageRequest(2);var rows=new ArrayList<>(List.of(1,2,3));
        var page=Page.fromFetched(rows,request,n->CursorCodec.encode(scope,new CursorCodec.TimestampPosition(position.at(),new UUID(0,n))));
        assertEquals(List.of(1,2),page.items());
        assertEquals(new UUID(0,2),CursorCodec.decode(page.nextCursor(),scope).id());
        rows.clear(); assertEquals(List.of(1,2),page.items());
        assertThrows(UnsupportedOperationException.class,()->page.items().add(4));
        assertThrows(IllegalArgumentException.class,()->Page.fromFetched(List.of(1,2,3,4),request,n->"unused"));
    }
    @Test void emptyAndExactPagesHaveNoContinuationAndWireFieldsAreCompatible() throws Exception {
        for(List<Integer> rows:List.of(List.<Integer>of(),List.of(1),List.of(1,2))) {
            var page=Page.fromFetched(rows,new PageRequest(2),n->{fail("No cursor needed");return null;});
            assertEquals(rows,page.items());assertNull(page.nextCursor());
        }
        var mapper=new tools.jackson.databind.ObjectMapper();
        assertEquals("{\"items\":[],\"nextCursor\":null}",mapper.writeValueAsString(new Page<>(List.of(),null)));
        assertThrows(IllegalArgumentException.class,()->new Page<>(IntStream.range(0,51).boxed().toList(),null));
        assertThrows(IllegalArgumentException.class,()->new Page<>(List.of(),CursorCodec.encode(scope,position)));
    }
}
