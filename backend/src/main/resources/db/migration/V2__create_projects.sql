CREATE TABLE projectflow.projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL
        REFERENCES projectflow.organizations(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL
        CONSTRAINT ck_projects_name_not_blank CHECK (name ~ '[^[:space:]]'),
    description VARCHAR(5000),
    status VARCHAR(20) NOT NULL DEFAULT 'PLANNED'
        CONSTRAINT ck_projects_status CHECK (status IN ('PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED')),
    created_by UUID NOT NULL REFERENCES projectflow.app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_projects_organization_created
    ON projectflow.projects(organization_id, created_at, id);

CREATE INDEX idx_projects_created_by
    ON projectflow.projects(created_by);
