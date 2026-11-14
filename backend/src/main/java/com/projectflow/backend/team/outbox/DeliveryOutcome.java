package com.projectflow.backend.team.outbox;

/** Only bounded codes, never provider text or Throwable messages. */
public record DeliveryOutcome(boolean success, boolean retryable, String code, long retryAfterSeconds) {
    public DeliveryOutcome {
        if (code != null && !java.util.Set.of("HTTP_AUTH","HTTP_PERMANENT","HTTP_RETRYABLE","RATE_LIMITED","TIMEOUT","IO_TEMPORARY","TLS_INVALID","AEAD_INVALID","PAYLOAD_INVALID","KEY_UNAVAILABLE","PROFILE_UNAVAILABLE").contains(code)) throw new IllegalArgumentException("Invalid delivery outcome.");
        retryAfterSeconds=Math.min(3600,Math.max(0,retryAfterSeconds));
    }
    public static DeliveryOutcome accepted() { return new DeliveryOutcome(true,false,null,0); }
    public static DeliveryOutcome retry(String code) { return new DeliveryOutcome(false,true,code,0); }
    public static DeliveryOutcome permanent(String code) { return new DeliveryOutcome(false,false,code,0); }
}
