-- Additive messaging upgrade. Existing messages/participants and notification history remain.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE projectflow.chat_conversations
 ADD COLUMN visibility varchar(7),
 ADD COLUMN description varchar(1000) NOT NULL DEFAULT '',
 ADD COLUMN archived_at timestamptz,
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
 ADD COLUMN is_default boolean NOT NULL DEFAULT false,
 ADD COLUMN next_message_seq bigint NOT NULL DEFAULT 0 CHECK(next_message_seq>=0);
-- Preserve existing channel privacy; never silently widen access.
UPDATE projectflow.chat_conversations SET visibility='PRIVATE' WHERE kind<>'DIRECT';
ALTER TABLE projectflow.chat_conversations ADD CONSTRAINT ck_chat_visibility
 CHECK ((kind='DIRECT' AND visibility IS NULL AND NOT is_default) OR
        (kind<>'DIRECT' AND visibility IS NOT NULL AND visibility IN ('PUBLIC','PRIVATE')));
ALTER TABLE projectflow.chat_conversations ADD CONSTRAINT ck_chat_default
 CHECK (NOT is_default OR (kind='ORGANIZATION' AND visibility='PUBLIC'));
CREATE UNIQUE INDEX uq_chat_default ON projectflow.chat_conversations(organization_id) WHERE is_default;
CREATE INDEX idx_chat_activity ON projectflow.chat_conversations(organization_id,updated_at DESC,id DESC);
ALTER TABLE projectflow.chat_messages ADD COLUMN message_seq bigint;
WITH ordered AS (SELECT id,row_number() OVER(PARTITION BY conversation_id ORDER BY created_at,id) AS seq FROM projectflow.chat_messages)
UPDATE projectflow.chat_messages m SET message_seq=o.seq FROM ordered o WHERE o.id=m.id;
ALTER TABLE projectflow.chat_messages ALTER COLUMN message_seq SET NOT NULL;
ALTER TABLE projectflow.chat_messages ADD CONSTRAINT ck_chat_sequence CHECK(message_seq>0);
CREATE UNIQUE INDEX uq_chat_sequence ON projectflow.chat_messages(conversation_id,message_seq);
UPDATE projectflow.chat_conversations c SET next_message_seq=coalesce((SELECT max(message_seq) FROM projectflow.chat_messages WHERE conversation_id=c.id),0);
ALTER TABLE projectflow.chat_participants ADD COLUMN last_read_seq bigint NOT NULL DEFAULT 0 CHECK(last_read_seq>=0);
UPDATE projectflow.chat_participants p SET last_read_seq=coalesce((SELECT max(message_seq) FROM projectflow.chat_messages m WHERE m.conversation_id=p.conversation_id AND m.created_at<=p.last_read_at),0);
ALTER TABLE projectflow.chat_messages ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE projectflow.chat_messages
 ADD COLUMN request_id uuid,
 ADD COLUMN request_hash varchar(64),
 ADD COLUMN reply_to uuid,
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ADD COLUMN deleted_at timestamptz,
 ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0),
 ADD CONSTRAINT uq_chat_message_conversation UNIQUE(id,conversation_id),
 ADD CONSTRAINT fk_chat_reply FOREIGN KEY(reply_to,conversation_id)
   REFERENCES projectflow.chat_messages(id,conversation_id),
 ADD CONSTRAINT ck_chat_request CHECK ((request_id IS NULL AND request_hash IS NULL) OR
   (request_id IS NOT NULL AND request_hash IS NOT NULL AND request_hash ~ '^[0-9a-f]{64}$'));
ALTER TABLE projectflow.chat_messages ALTER COLUMN body DROP NOT NULL;
ALTER TABLE projectflow.chat_messages DROP CONSTRAINT chat_messages_body_check;
ALTER TABLE projectflow.chat_messages ADD CONSTRAINT ck_chat_message_body
 CHECK ((deleted_at IS NULL AND body IS NOT NULL AND body ~ '[^[:space:]]') OR
        (deleted_at IS NOT NULL AND body IS NULL));
CREATE UNIQUE INDEX uq_chat_message_request ON projectflow.chat_messages(conversation_id,sender_id,request_id)
 WHERE request_id IS NOT NULL;
CREATE INDEX idx_chat_message_search ON projectflow.chat_messages USING gin(to_tsvector('simple',coalesce(body,''))) WHERE deleted_at IS NULL;
CREATE TABLE projectflow.chat_reactions (
 conversation_id uuid NOT NULL,
 message_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES projectflow.app_users(id),
 emoji varchar(16) NOT NULL CHECK(emoji IN ('👍','❤️','😂','🎉','👀','✅')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(message_id,user_id,emoji),
 FOREIGN KEY(message_id,conversation_id) REFERENCES projectflow.chat_messages(id,conversation_id) ON DELETE CASCADE
);
CREATE TABLE projectflow.chat_mentions (
 conversation_id uuid NOT NULL,
 message_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES projectflow.app_users(id),
 PRIMARY KEY(message_id,user_id),
 FOREIGN KEY(message_id,conversation_id) REFERENCES projectflow.chat_messages(id,conversation_id) ON DELETE CASCADE
);
ALTER TABLE projectflow.notifications ALTER COLUMN activity_id DROP NOT NULL;
ALTER TABLE projectflow.notifications
 ADD COLUMN conversation_id uuid,
 ADD COLUMN message_id uuid,
 ADD COLUMN dedupe_key varchar(160),
 ADD CONSTRAINT fk_notification_chat FOREIGN KEY(organization_id,conversation_id)
   REFERENCES projectflow.chat_conversations(organization_id,id) ON DELETE CASCADE,
 ADD CONSTRAINT fk_notification_message FOREIGN KEY(message_id,conversation_id)
   REFERENCES projectflow.chat_messages(id,conversation_id) ON DELETE CASCADE;
ALTER TABLE projectflow.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE projectflow.notifications DROP CONSTRAINT notifications_check;
ALTER TABLE projectflow.notifications ADD CONSTRAINT ck_notification_kind
 CHECK ((kind IN ('TASK_ASSIGNED','MENTION') AND activity_id IS NOT NULL AND conversation_id IS NULL AND message_id IS NULL
           AND ((kind='MENTION' AND comment_id IS NOT NULL) OR (kind='TASK_ASSIGNED' AND comment_id IS NULL)))
 OR (kind IN ('CHAT_MESSAGE','CHAT_MENTION','CHAT_REPLY','CHANNEL_INVITE') AND activity_id IS NULL AND comment_id IS NULL
     AND conversation_id IS NOT NULL AND dedupe_key IS NOT NULL AND (kind='CHANNEL_INVITE' OR message_id IS NOT NULL)));
CREATE UNIQUE INDEX uq_notification_chat_event ON projectflow.notifications(organization_id,recipient_id,dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_notification_chat ON projectflow.notifications(organization_id,conversation_id,recipient_id);
-- One default channel per existing organization; retry safety is the unique default key.
INSERT INTO projectflow.chat_conversations(organization_id,kind,name,created_by,visibility,is_default)
 SELECT id,'ORGANIZATION','General',created_by,'PUBLIC',true FROM projectflow.organizations
 ON CONFLICT(organization_id) WHERE is_default DO NOTHING;
