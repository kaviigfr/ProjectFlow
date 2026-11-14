package com.projectflow.backend.team.outbox;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.OffsetDateTime;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.springframework.stereotype.Component;
import com.projectflow.backend.team.TeamService;

@Component
public final class InvitationTokenCipher {
    private final InvitationOutboxConfiguration config;
    public InvitationTokenCipher(InvitationOutboxConfiguration config) { this.config = config; }

    /** Metadata is nonsecret, but must never be emitted as a diagnostic payload. */
    public record Metadata(UUID job, UUID invitation, UUID organization, UUID creator, String role,
            String email, String hash, OffsetDateTime expires, OffsetDateTime deadline, String keyId,
            String profileId, byte[] profileDigest) {
        @Override public String toString() { return "InvitationMetadata[redacted]"; }
    }
    private byte[] aad(Metadata m) throws IOException {
        var bytes = new ByteArrayOutputStream();
        try (var out = new DataOutputStream(bytes)) {
            out.write("ProjectFlow/invitation-outbox/v1\0".getBytes(StandardCharsets.US_ASCII)); out.writeByte(1);
            for (UUID id : List.of(m.job, m.invitation, m.organization, m.creator)) { out.writeLong(id.getMostSignificantBits()); out.writeLong(id.getLeastSignificantBits()); }
            if (!Set.of("ADMIN", "MEMBER").contains(m.role)) throw new IllegalArgumentException();
            out.writeByte(m.role.equals("ADMIN") ? 1 : 2);
            out.write(InvitationOutboxConfiguration.sha256(m.email.getBytes(StandardCharsets.UTF_8)));
            out.write(HexFormat.of().parseHex(m.hash));
            for (var t : List.of(m.expires, m.deadline)) { out.writeLong(t.toEpochSecond()); out.writeInt(t.getNano()); }
            if (!m.keyId.matches("[0-9a-f]{64}") || !m.profileId.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}") || m.profileDigest.length != 32) throw new IllegalArgumentException();
            out.write(m.keyId.getBytes(StandardCharsets.US_ASCII));
            out.writeShort(m.profileId.length()); out.write(m.profileId.getBytes(StandardCharsets.US_ASCII)); out.write(m.profileDigest);
        }
        return bytes.toByteArray();
    }
    public byte[] encrypt(String token, Metadata metadata, byte[] nonce) {
        byte[] plain = token.getBytes(StandardCharsets.US_ASCII);
        try {
            if (!token.matches("[A-Za-z0-9_-]{43}") || nonce.length != 12) throw new IllegalArgumentException();
            return cipher(Cipher.ENCRYPT_MODE, metadata, nonce).doFinal(plain);
        } catch (Exception ignored) { throw new CryptoFailure(); }
        finally { Arrays.fill(plain, (byte) 0); }
    }
    public String decrypt(Metadata metadata, byte[] nonce, byte[] ciphertext) {
        byte[] plain = null;
        try {
            if (nonce.length != 12 || ciphertext.length != 59) throw new IllegalArgumentException();
            plain = cipher(Cipher.DECRYPT_MODE, metadata, nonce).doFinal(ciphertext);
            String token = new String(plain, StandardCharsets.US_ASCII);
            if (!token.matches("[A-Za-z0-9_-]{43}") || !MessageDigest.isEqual(HexFormat.of().parseHex(metadata.hash), HexFormat.of().parseHex(TeamService.hash(token)))) throw new IllegalArgumentException();
            return token;
        } catch (Exception ignored) { throw new CryptoFailure(); }
        finally { if (plain != null) Arrays.fill(plain, (byte) 0); }
    }
    private Cipher cipher(int mode, Metadata m, byte[] nonce) throws Exception {
        var key = config.key(m.keyId); if (key == null) throw new IllegalArgumentException();
        var cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(mode, key, new GCMParameterSpec(128, nonce)); cipher.updateAAD(aad(m)); return cipher;
    }
    public static final class CryptoFailure extends RuntimeException {
        public CryptoFailure() { super("Invitation cryptography failed.", null, false, false); }
    }
}
