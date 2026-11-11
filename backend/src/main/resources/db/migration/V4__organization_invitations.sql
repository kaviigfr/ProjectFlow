CREATE TABLE projectflow.organization_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES projectflow.organizations(id) ON DELETE CASCADE,
    email VARCHAR(254) NOT NULL CHECK (email = lower(btrim(email)) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
    role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'MEMBER')),
    token_hash VARCHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    created_by UUID NOT NULL REFERENCES projectflow.app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at),
    accepted_at TIMESTAMPTZ,
    accepted_by UUID REFERENCES projectflow.app_users(id),
    revoked_at TIMESTAMPTZ,
    CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
    CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX uq_invitations_pending_email ON projectflow.organization_invitations(organization_id, email)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX idx_invitations_organization ON projectflow.organization_invitations(organization_id, created_at, id);
CREATE INDEX idx_invitations_creator ON projectflow.organization_invitations(created_by);
CREATE INDEX idx_invitations_acceptor ON projectflow.organization_invitations(accepted_by);
