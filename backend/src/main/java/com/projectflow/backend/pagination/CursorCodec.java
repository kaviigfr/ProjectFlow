package com.projectflow.backend.pagination;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.security.*;
import java.time.*;
import java.util.*;
import com.projectflow.backend.api.ApiException;
import org.springframework.http.HttpStatus;

/** URL-safe opaque continuation, NOT encryption, a signature, or an authorization credential. */
public final class CursorCodec {
    public static final int VERSION = 1;
    public static final int MAX_CURSOR_LENGTH = 1024;
    private CursorCodec() {}

    public sealed interface Position permits TimestampPosition, NamePosition { UUID id(); }
    public record TimestampPosition(OffsetDateTime at, UUID id) implements Position {
        public TimestampPosition {
            Objects.requireNonNull(at); Objects.requireNonNull(id);
            at = at.withOffsetSameInstant(ZoneOffset.UTC);
            // PostgreSQL timestamps have microsecond precision. Never silently truncate a boundary.
            if (at.getYear() < 1 || at.getYear() > 9999 || at.getNano() % 1000 != 0)
                throw new IllegalArgumentException("Invalid timestamp boundary");
        }
    }
    public record NamePosition(String name, UUID id) implements Position {
        public NamePosition {
            Objects.requireNonNull(id);
            if (name == null || name.length() > 150) throw new IllegalArgumentException("Invalid name boundary");
            utf8(name); // Reject unpaired surrogates rather than replacing them during encoding.
        }
    }

    public static String encode(CursorScope scope, Position position) {
        Objects.requireNonNull(scope); Objects.requireNonNull(position);
        if ((scope.order() == CursorScope.Order.NAME_ASC) != (position instanceof NamePosition))
            throw new IllegalArgumentException("Boundary does not match ordering");
        try {
            var bytes = new ByteArrayOutputStream();
            var out = new DataOutputStream(bytes);
            out.writeByte(VERSION);
            out.writeByte(scope.order().wireCode());
            out.write(fingerprint(scope));
            if (position instanceof TimestampPosition time) {
                out.writeLong(time.at().toEpochSecond()); out.writeInt(time.at().getNano());
            } else {
                byte[] name = utf8(((NamePosition)position).name());
                out.writeShort(name.length); out.write(name);
            }
            out.writeLong(position.id().getMostSignificantBits());
            out.writeLong(position.id().getLeastSignificantBits());
            String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes.toByteArray());
            if (token.length() > MAX_CURSOR_LENGTH) throw new IllegalArgumentException("Cursor exceeds maximum size");
            return token;
        } catch (IOException ex) { throw new IllegalStateException("Cursor encoding failed"); }
    }

    /** Null means first page. Empty or malformed supplied tokens are errors, never first-page fallbacks. */
    public static Position decode(String token, CursorScope expected) {
        Objects.requireNonNull(expected);
        if (token == null) return null;
        try {
            if (!isCanonicalToken(token)) throw new IllegalArgumentException();
            var in = new DataInputStream(new ByteArrayInputStream(Base64.getUrlDecoder().decode(token)));
            if (in.readUnsignedByte() != VERSION || in.readUnsignedByte() != expected.order().wireCode())
                throw new IllegalArgumentException();
            byte[] scope = in.readNBytes(32);
            if (!MessageDigest.isEqual(scope, fingerprint(expected))) throw new IllegalArgumentException();
            OffsetDateTime at = null; String name = null;
            if (expected.order() == CursorScope.Order.NAME_ASC) {
                int length = in.readUnsignedShort();
                if (length > 600) throw new IllegalArgumentException();
                byte[] data = in.readNBytes(length);
                if (data.length != length) throw new IllegalArgumentException();
                name = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                        .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(data)).toString();
            } else {
                long seconds = in.readLong(); int nanos = in.readInt();
                if (nanos < 0 || nanos > 999999999) throw new IllegalArgumentException();
                at = OffsetDateTime.ofInstant(Instant.ofEpochSecond(seconds, nanos), ZoneOffset.UTC);
            }
            UUID id = new UUID(in.readLong(), in.readLong());
            if (in.available() != 0) throw new IllegalArgumentException();
            return name == null ? new TimestampPosition(at, id) : new NamePosition(name, id);
        } catch (IOException | IllegalArgumentException | DateTimeException ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_CURSOR", "Pagination cursor is invalid for this request.");
        }
    }

    static boolean isCanonicalToken(String token) {
        if (token == null || token.isEmpty() || token.length() > MAX_CURSOR_LENGTH || !token.matches("[A-Za-z0-9_-]+")) return false;
        try {
            byte[] bytes = Base64.getUrlDecoder().decode(token);
            return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes).equals(token);
        } catch (IllegalArgumentException ex) { return false; }
    }

    private static byte[] utf8(String value) {
        try {
            ByteBuffer encoded = StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).encode(java.nio.CharBuffer.wrap(value));
            byte[] bytes = new byte[encoded.remaining()]; encoded.get(bytes); return bytes;
        } catch (CharacterCodingException ex) { throw new IllegalArgumentException("Invalid text encoding"); }
    }

    private static byte[] fingerprint(CursorScope scope) {
        try {
            var bytes = new ByteArrayOutputStream(); var out = new DataOutputStream(bytes);
            out.writeUTF(scope.resource()); out.writeUTF(scope.order().name());
            out.writeInt(scope.context().size());
            for (var entry : scope.context().entrySet()) { out.writeUTF(entry.getKey()); out.writeUTF(entry.getValue()); }
            return MessageDigest.getInstance("SHA-256").digest(bytes.toByteArray());
        } catch (IOException | NoSuchAlgorithmException ex) { throw new IllegalStateException("Cursor context encoding failed"); }
    }
}
