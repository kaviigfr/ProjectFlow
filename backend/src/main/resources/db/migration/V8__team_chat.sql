-- ProjectFlow Chat v1
-- Tenant boundaries are additionally enforced by the application service.

ALTER TABLE projectflow.projects
    ADD CONSTRAINT uq_chat_projects_org_id
    UNIQUE (organization_id, id);

CREATE TABLE projectflow.chat_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL
        REFERENCES projectflow.organizations(id) ON DELETE CASCADE,
    project_id UUID,
    kind VARCHAR(20) NOT NULL
        CHECK (kind IN ('DIRECT', 'ORGANIZATION', 'PROJECT')),
    name VARCHAR(150),
    created_by UUID NOT NULL
        REFERENCES projectflow.app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_chat_conversation_org_id
        UNIQUE (organization_id, id),

    CONSTRAINT fk_chat_conversation_project
        FOREIGN KEY (organization_id, project_id)
        REFERENCES projectflow.projects(organization_id, id),

    CONSTRAINT ck_chat_conversation_shape
        CHECK (
            (kind = 'DIRECT'
                AND project_id IS NULL AND name IS NULL)
            OR
            (kind = 'ORGANIZATION'
                AND project_id IS NULL AND name IS NOT NULL
                AND name ~ '[^[:space:]]')
            OR
            (kind = 'PROJECT'
                AND project_id IS NOT NULL AND name IS NOT NULL
                AND name ~ '[^[:space:]]')
        )
);

CREATE TABLE projectflow.chat_participants (
    organization_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    user_id UUID NOT NULL,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_read_at TIMESTAMPTZ,

    PRIMARY KEY (conversation_id, user_id),

    CONSTRAINT fk_chat_participant_conversation
        FOREIGN KEY (organization_id, conversation_id)
        REFERENCES projectflow.chat_conversations(organization_id, id)
        ON DELETE CASCADE,

    CONSTRAINT fk_chat_participant_membership
        FOREIGN KEY (organization_id, user_id)
        REFERENCES projectflow.organization_memberships(organization_id, user_id)
        ON DELETE CASCADE
);

CREATE TABLE projectflow.chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    sender_id UUID NOT NULL,
    body VARCHAR(4000) NOT NULL
        CHECK (body ~ '[^[:space:]]'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    edited_at TIMESTAMPTZ,

    CONSTRAINT fk_chat_message_conversation
        FOREIGN KEY (organization_id, conversation_id)
        REFERENCES projectflow.chat_conversations(organization_id, id)
        ON DELETE CASCADE,

    CONSTRAINT fk_chat_message_sender
        FOREIGN KEY (conversation_id, sender_id)
        REFERENCES projectflow.chat_participants(conversation_id, user_id),

    CONSTRAINT ck_chat_message_edit_time
        CHECK (edited_at IS NULL OR edited_at >= created_at)
);

CREATE INDEX idx_chat_conversations_org
    ON projectflow.chat_conversations
    (organization_id, created_at DESC, id);

CREATE INDEX idx_chat_conversations_project
    ON projectflow.chat_conversations
    (project_id)
    WHERE project_id IS NOT NULL;

CREATE INDEX idx_chat_participants_user
    ON projectflow.chat_participants
    (organization_id, user_id, conversation_id);

CREATE INDEX idx_chat_messages_history
    ON projectflow.chat_messages
    (conversation_id, created_at DESC, id DESC);

CREATE INDEX idx_chat_messages_sender
    ON projectflow.chat_messages
    (sender_id);
