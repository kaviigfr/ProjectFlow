package com.projectflow.backend.team.outbox;

import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** Immutable startup snapshot. Never serialize configuration or retain parsing exception causes. */
@Component
public final class InvitationOutboxConfiguration {
    private final Map<String, SecretKey> keys = new LinkedHashMap<>();
    private final Map<String, Profile> profiles = new LinkedHashMap<>();
    private final String activeKey, activeProfile;
    public final boolean webhook, workerEnabled;
    public final int concurrency, pollMillis;

    public InvitationOutboxConfiguration(Environment env) {
        webhook = "webhook".equals(env.getProperty("app.invitations.mode", "disabled"));
        workerEnabled = env.getProperty("app.invitations.outbox.worker-enabled", Boolean.class, false);
        concurrency = env.getProperty("app.invitations.outbox.concurrency", Integer.class, 2);
        pollMillis = env.getProperty("app.invitations.outbox.poll-ms", Integer.class, 2000);
        activeKey = env.getProperty("app.invitations.outbox.active-key-id", "");
        activeProfile = env.getProperty("app.invitations.profile-id", "");
        try {
            if (concurrency < 1 || concurrency > 8 || pollMillis < 1000 || pollMillis > 60000) throw new IllegalArgumentException();
            if (!webhook) return;
            var mapper = new ObjectMapper();
            var root = mapper.readTree(env.getProperty("app.invitations.outbox.keys-json", "{}"));
            if (!root.isObject() || root.size() < 1 || root.size() > 8) throw new IllegalArgumentException();
            for (var entry : root.properties()) {
                byte[] raw = Base64.getDecoder().decode(entry.getValue().asText());
                try {
                    if (raw.length != 32 || !entry.getKey().equals(fingerprint(raw))) throw new IllegalArgumentException();
                    keys.put(entry.getKey(), new SecretKeySpec(raw, "AES"));
                } finally { Arrays.fill(raw, (byte) 0); }
            }
            if (!keys.containsKey(activeKey)) throw new IllegalArgumentException();
            profiles.put(activeProfile, new Profile(activeProfile, env.getProperty("app.invitations.site-url", ""),
                    env.getProperty("app.invitations.webhook-url", ""), env.getProperty("app.invitations.webhook-secret", "")));
            var previous = mapper.readTree(env.getProperty("app.invitations.previous-profiles-json", "{}"));
            if (!previous.isObject() || previous.size() > 7) throw new IllegalArgumentException();
            for (var entry : previous.properties()) {
                var value = entry.getValue();
                if (!value.isObject() || value.size() != 3) throw new IllegalArgumentException();
                String secretEnv = value.path("secretEnv").asText();
                if (!secretEnv.matches("INVITATION_WEBHOOK_SECRET[A-Z0-9_]*")) throw new IllegalArgumentException();
                var profile = new Profile(entry.getKey(), value.path("siteUrl").asText(), value.path("webhookUrl").asText(), env.getProperty(secretEnv, ""));
                if (profiles.putIfAbsent(entry.getKey(), profile) != null) throw new IllegalArgumentException();
            }
        } catch (Exception ignored) { throw new IllegalStateException("Invalid invitation outbox configuration."); }
    }
    public String activeKeyId() { return activeKey; }
    public Set<String> keyIds() { return Collections.unmodifiableSet(keys.keySet()); }
    public SecretKey key(String id) { return keys.get(id); }
    public Profile activeProfile() { return profiles.get(activeProfile); }
    public Collection<Profile> profiles() { return Collections.unmodifiableCollection(profiles.values()); }
    public Profile profile(String id, byte[] digest) {
        var p = profiles.get(id);
        return p != null && MessageDigest.isEqual(p.digest, digest) ? p : null;
    }
    public static String fingerprint(byte[] bytes) { return HexFormat.of().formatHex(sha256(bytes)); }
    static byte[] sha256(byte[] bytes) {
        try { return MessageDigest.getInstance("SHA-256").digest(bytes); }
        catch (GeneralSecurityException ignored) { throw new IllegalStateException("Cryptography unavailable."); }
    }
    @Override public String toString() { return "InvitationOutboxConfiguration[redacted]"; }

    public static final class Profile {
        private final String id, site, webhook, secret;
        private final byte[] digest;
        Profile(String id, String site, String webhook, String secret) throws IOException {
            if (!id.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}") || secret.isBlank() || secret.contains("\r") || secret.contains("\n")) throw new IllegalArgumentException();
            URI s = URI.create(site), w = URI.create(webhook);
            if (!"https".equals(s.getScheme()) || s.getHost() == null || s.getUserInfo() != null || s.getQuery() != null || s.getFragment() != null
                    || !"https".equals(w.getScheme()) || w.getHost() == null || w.getUserInfo() != null || w.getFragment() != null) throw new IllegalArgumentException();
            // Only the site origin affects the absolute acceptance path; canonicalize before digesting.
            this.site = new URIBuilder(s).origin(); this.webhook = w.toASCIIString(); this.secret = secret; this.id = id;
            var bytes = new ByteArrayOutputStream();
            try (var out = new DataOutputStream(bytes)) {
                out.writeByte(1);
                for (String value : List.of(this.site, this.webhook, "1")) {
                    byte[] b = value.getBytes(StandardCharsets.UTF_8); out.writeInt(b.length); out.write(b);
                }
            }
            digest = sha256(bytes.toByteArray());
        }
        public String id() { return id; }
        public byte[] digest() { return digest.clone(); }
        String link(String token) { return URI.create(site).resolve("/invitations/accept#token=" + token).toString(); }
        String webhook() { return webhook; }
        String secret() { return secret; }
        @Override public String toString() { return "DeliveryProfile[redacted]"; }
    }
    private record URIBuilder(URI uri) {
        String origin() { return uri.getScheme() + "://" + uri.getHost().toLowerCase(Locale.ROOT) + (uri.getPort() == -1 || uri.getPort() == 443 ? "" : ":" + uri.getPort()); }
    }
}
