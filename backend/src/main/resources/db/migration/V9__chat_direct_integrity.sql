SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE projectflow.chat_conversations,
           projectflow.chat_participants,
           projectflow.chat_messages IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE projectflow.chat_conversations
    ADD COLUMN direct_user_low UUID,
    ADD COLUMN direct_user_high UUID;

DO $$
BEGIN
    IF EXISTS (
        SELECT c.id
        FROM projectflow.chat_conversations c
        LEFT JOIN projectflow.chat_participants p
          ON p.organization_id = c.organization_id AND p.conversation_id = c.id
        WHERE c.kind = 'DIRECT'
        GROUP BY c.id
        HAVING count(p.user_id) <> 2
    ) THEN
        RAISE EXCEPTION 'Direct conversation needs explicit participant recovery';
    END IF;
    IF EXISTS (
        SELECT 1 FROM projectflow.chat_messages m
        LEFT JOIN projectflow.app_users u ON u.id = m.sender_id
        WHERE u.id IS NULL
    ) THEN
        RAISE EXCEPTION 'Message sender profile recovery required';
    END IF;
END $$;

-- PostgreSQL UUID ordering, not Java UUID.compareTo or unsupported min(uuid).
WITH pairs AS (
    SELECT c.id, array_agg(p.user_id ORDER BY p.user_id) AS users
    FROM projectflow.chat_conversations c
    JOIN projectflow.chat_participants p
      ON p.organization_id = c.organization_id AND p.conversation_id = c.id
    WHERE c.kind = 'DIRECT'
    GROUP BY c.id
)
UPDATE projectflow.chat_conversations c
SET direct_user_low = pairs.users[1], direct_user_high = pairs.users[2]
FROM pairs WHERE c.id = pairs.id;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM projectflow.chat_conversations WHERE kind = 'DIRECT'
        GROUP BY organization_id, direct_user_low, direct_user_high
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate direct conversations require explicit resolution';
    END IF;
END $$;

ALTER TABLE projectflow.chat_conversations
    DROP CONSTRAINT ck_chat_conversation_shape,
    ADD CONSTRAINT ck_chat_conversation_shape CHECK (
        (kind = 'DIRECT' AND project_id IS NULL AND name IS NULL
            AND direct_user_low IS NOT NULL AND direct_user_high IS NOT NULL
            AND direct_user_low < direct_user_high)
        OR
        (kind = 'ORGANIZATION' AND project_id IS NULL AND name IS NOT NULL
            AND direct_user_low IS NULL AND direct_user_high IS NULL
            AND name ~ '[^[:space:]]')
        OR
        (kind = 'PROJECT' AND project_id IS NOT NULL AND name IS NOT NULL
            AND direct_user_low IS NULL AND direct_user_high IS NULL
            AND name ~ '[^[:space:]]')
    );

CREATE UNIQUE INDEX uq_chat_direct_pair
    ON projectflow.chat_conversations
        (organization_id, direct_user_low, direct_user_high)
    WHERE kind = 'DIRECT';

-- Establish/validate the new reference before removing the old reference.
ALTER TABLE projectflow.chat_messages
    ADD CONSTRAINT fk_chat_message_sender_app_user
    FOREIGN KEY (sender_id) REFERENCES projectflow.app_users(id);
ALTER TABLE projectflow.chat_messages
    DROP CONSTRAINT fk_chat_message_sender;
ALTER TABLE projectflow.chat_messages
    RENAME CONSTRAINT fk_chat_message_sender_app_user TO fk_chat_message_sender;
