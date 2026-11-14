CREATE TABLE projectflow.invitation_outbox_nonces (
    key_id VARCHAR(64) NOT NULL CHECK (key_id ~ '^[0-9a-f]{64}$'),
    nonce BYTEA NOT NULL CHECK (octet_length(nonce) = 12),
    reserved_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (key_id, nonce)
);

CREATE TABLE projectflow.invitation_delivery_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invitation_id UUID NOT NULL UNIQUE
        REFERENCES projectflow.organization_invitations(id) ON DELETE CASCADE,
    state VARCHAR(12) NOT NULL DEFAULT 'PENDING'
        CHECK (state IN ('PENDING','LEASED','RETRY','SUCCEEDED','DEAD','CANCELLED','EXPIRED')),
    envelope_version SMALLINT NOT NULL DEFAULT 1 CHECK (envelope_version = 1),
    key_id VARCHAR(64) NOT NULL,
    nonce BYTEA NOT NULL,
    ciphertext BYTEA,
    delivery_profile_id VARCHAR(64) NOT NULL
        CHECK (delivery_profile_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    delivery_profile_digest BYTEA NOT NULL CHECK (octet_length(delivery_profile_digest) = 32),
    attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    lease_token UUID,
    lease_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    delivery_deadline TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    last_error_code VARCHAR(40)
        CHECK (last_error_code ~ '^[A-Z][A-Z0-9_]{0,39}$'),
    FOREIGN KEY (key_id, nonce)
        REFERENCES projectflow.invitation_outbox_nonces(key_id, nonce) ON DELETE RESTRICT,
    UNIQUE (key_id, nonce),
    CHECK (delivery_deadline > created_at
           AND delivery_deadline <= created_at + INTERVAL '24 hours'),
    CHECK (next_attempt_at >= created_at AND updated_at >= created_at),
    CHECK (state NOT IN ('PENDING','RETRY') OR next_attempt_at < delivery_deadline),
    CHECK (ciphertext IS NULL OR octet_length(ciphertext) = 59),
    CHECK ((state = 'LEASED' AND lease_token IS NOT NULL AND lease_until IS NOT NULL
             AND lease_until > updated_at)
        OR (state <> 'LEASED' AND lease_token IS NULL AND lease_until IS NULL)),
    CHECK ((state IN ('PENDING','RETRY','LEASED') AND ciphertext IS NOT NULL
             AND finished_at IS NULL)
        OR (state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED') AND ciphertext IS NULL
             AND finished_at IS NOT NULL AND finished_at >= created_at)),
    CHECK ((state = 'PENDING' AND attempt_count = 0)
        OR (state = 'RETRY' AND attempt_count BETWEEN 1 AND 7)
        OR (state = 'LEASED' AND attempt_count BETWEEN 1 AND 8)
        OR state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED'))
);

CREATE INDEX idx_invitation_outbox_due
    ON projectflow.invitation_delivery_outbox(next_attempt_at, id)
    WHERE state IN ('PENDING','RETRY');
CREATE INDEX idx_invitation_outbox_lease
    ON projectflow.invitation_delivery_outbox(lease_until, id)
    WHERE state = 'LEASED';
CREATE INDEX idx_invitation_outbox_deadline
    ON projectflow.invitation_delivery_outbox(delivery_deadline, id)
    WHERE state IN ('PENDING','RETRY','LEASED');
CREATE INDEX idx_invitation_outbox_retention
    ON projectflow.invitation_delivery_outbox(finished_at, id)
    WHERE state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED');
CREATE INDEX idx_invitation_outbox_live_key
    ON projectflow.invitation_delivery_outbox(key_id, delivery_profile_id, id)
    WHERE state IN ('PENDING','RETRY','LEASED');
