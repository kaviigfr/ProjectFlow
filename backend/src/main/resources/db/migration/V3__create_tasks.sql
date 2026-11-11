-- Composite references enforce that task scope and assignee membership agree.
ALTER TABLE projectflow.projects ADD CONSTRAINT uq_projects_id_organization UNIQUE (id, organization_id);

CREATE TABLE projectflow.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES projectflow.organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL,
    title VARCHAR(150) NOT NULL CHECK (title ~ '[^[:space:]]'),
    description VARCHAR(5000),
    status VARCHAR(20) NOT NULL DEFAULT 'BACKLOG'
        CHECK (status IN ('BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE')),
    priority VARCHAR(10) NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    due_date DATE CHECK (due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    assignee_id UUID,
    created_by UUID NOT NULL REFERENCES projectflow.app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_tasks_project_scope FOREIGN KEY (project_id, organization_id)
        REFERENCES projectflow.projects(id, organization_id) ON DELETE CASCADE,
    CONSTRAINT fk_tasks_assignee_membership FOREIGN KEY (organization_id, assignee_id)
        REFERENCES projectflow.organization_memberships(organization_id, user_id)
        ON DELETE SET NULL (assignee_id)
);
CREATE INDEX idx_tasks_project_created ON projectflow.tasks(organization_id, project_id, created_at, id);
CREATE INDEX idx_tasks_assignee ON projectflow.tasks(organization_id, assignee_id);
CREATE INDEX idx_tasks_created_by ON projectflow.tasks(created_by);
