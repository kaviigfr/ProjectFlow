package com.projectflow.backend.team;

/** Local development link formatting only. Production delivery uses the encrypted outbox. Never log arguments. */
public interface InvitationDelivery {
    /** Reject unavailable modes before reservation or invitation database work. No delivery occurs. */
    void requireAvailable();

    /** Returns a link only for explicitly gated local development; otherwise fails closed. */
    String deliver(String email, String token);
}
