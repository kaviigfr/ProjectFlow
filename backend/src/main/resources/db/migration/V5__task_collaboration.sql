-- Scope references avoid copying project/user display data into history.
ALTER TABLE projectflow.tasks ADD CONSTRAINT uq_tasks_id_organization UNIQUE (id, organization_id);
CREATE TABLE projectflow.task_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    task_id UUID NOT NULL,
    author_id UUID REFERENCES projectflow.app_users(id) ON DELETE SET NULL,
    body VARCHAR(5000),
    request_id UUID NOT NULL,
    request_hash VARCHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT fk_comments_task FOREIGN KEY (task_id, organization_id) REFERENCES projectflow.tasks(id, organization_id) ON DELETE CASCADE,
    CONSTRAINT uq_comments_scope UNIQUE (id, organization_id),
    CONSTRAINT uq_comments_request UNIQUE (organization_id, task_id, author_id, request_id),
    CHECK ((deleted_at IS NULL AND body IS NOT NULL AND body ~ '[^[:space:]]') OR (deleted_at IS NOT NULL AND body IS NULL))
);
CREATE INDEX idx_comments_task_page ON projectflow.task_comments(organization_id, task_id, created_at DESC, id DESC);
CREATE INDEX idx_comments_author ON projectflow.task_comments(author_id);
CREATE TABLE projectflow.task_activity (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    task_id UUID NOT NULL,
    actor_id UUID REFERENCES projectflow.app_users(id) ON DELETE SET NULL,
    event_type VARCHAR(30) NOT NULL CHECK (event_type IN ('TASK_CREATED','STATUS_CHANGED','PRIORITY_CHANGED','ASSIGNEE_CHANGED','TASK_EDITED','COMMENT_CREATED','COMMENT_EDITED','COMMENT_DELETED')),
    field_name VARCHAR(20) CHECK (field_name IN ('status','priority','assigneeId','title','description','dueDate')),
    before_value VARCHAR(40),
    after_value VARCHAR(40),
    comment_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_activity_scope UNIQUE (id, organization_id),
    FOREIGN KEY (task_id, organization_id) REFERENCES projectflow.tasks(id, organization_id) ON DELETE CASCADE,
    FOREIGN KEY (comment_id, organization_id) REFERENCES projectflow.task_comments(id, organization_id) ON DELETE CASCADE,
    -- Sensitive title/description/comment bodies are never copied into activity.
    CHECK (field_name IN ('status','priority','assigneeId') OR (before_value IS NULL AND after_value IS NULL))
);
CREATE INDEX idx_activity_task_page ON projectflow.task_activity(organization_id, task_id, created_at DESC, id DESC);
CREATE INDEX idx_activity_actor ON projectflow.task_activity(actor_id);
CREATE INDEX idx_activity_comment ON projectflow.task_activity(comment_id, organization_id);
CREATE TABLE projectflow.comment_mentions (
    organization_id UUID NOT NULL,
    comment_id UUID NOT NULL,
    user_id UUID NOT NULL,
    PRIMARY KEY (comment_id, user_id),
    FOREIGN KEY (comment_id, organization_id) REFERENCES projectflow.task_comments(id, organization_id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, user_id) REFERENCES projectflow.organization_memberships(organization_id, user_id) ON DELETE CASCADE
);
CREATE INDEX idx_mentions_member ON projectflow.comment_mentions(organization_id, user_id);
CREATE TABLE projectflow.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    recipient_id UUID NOT NULL,
    activity_id UUID NOT NULL,
    comment_id UUID,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('TASK_ASSIGNED','MENTION')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    read_at TIMESTAMPTZ,
    FOREIGN KEY (organization_id, recipient_id) REFERENCES projectflow.organization_memberships(organization_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (activity_id, organization_id) REFERENCES projectflow.task_activity(id, organization_id) ON DELETE CASCADE,
    FOREIGN KEY (comment_id, organization_id) REFERENCES projectflow.task_comments(id, organization_id) ON DELETE CASCADE,
    UNIQUE (organization_id, recipient_id, activity_id),
    CHECK ((kind = 'MENTION' AND comment_id IS NOT NULL) OR (kind = 'TASK_ASSIGNED' AND comment_id IS NULL))
);
CREATE UNIQUE INDEX uq_notification_comment_recipient ON projectflow.notifications(organization_id, recipient_id, comment_id) WHERE kind = 'MENTION';
CREATE INDEX idx_notifications_page ON projectflow.notifications(organization_id, recipient_id, created_at DESC, id DESC);
CREATE INDEX idx_notifications_unread ON projectflow.notifications(organization_id, recipient_id) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_activity ON projectflow.notifications(activity_id, organization_id);
CREATE INDEX idx_notifications_comment ON projectflow.notifications(comment_id, organization_id);
