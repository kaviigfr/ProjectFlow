package com.projectflow.backend.team;

/** A token-bearing link may leave this boundary only through configured delivery. Never log arguments. */
public interface InvitationDelivery {
    /** Returns a development link only when explicitly configured for local development; otherwise null. */
    String deliver(String email, String token);
}
