package com.projectflow.backend.chat;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class ChatRepository {
    private final JdbcTemplate jdbc;

    public ChatRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Conversation(
            UUID id,
            UUID organizationId,
            String kind,
            String name,
            OffsetDateTime createdAt
    ) {}

    public record Message(
            UUID id,
            UUID conversationId,
            UUID senderId,
            String body,
            OffsetDateTime createdAt
    ) {}

    public boolean isMember(UUID organizationId, UUID userId) {
        Boolean found = jdbc.queryForObject("""
            SELECT EXISTS (
                SELECT 1
                FROM projectflow.organization_memberships
                WHERE organization_id = ? AND user_id = ?
            )
            """, Boolean.class, organizationId, userId);
        return Boolean.TRUE.equals(found);
    }

    public boolean isParticipant(UUID organizationId, UUID conversationId, UUID userId) {
        Boolean found = jdbc.queryForObject("""
            SELECT EXISTS (
                SELECT 1
                FROM projectflow.chat_participants
                WHERE organization_id = ?
                  AND conversation_id = ?
                  AND user_id = ?
            )
            """, Boolean.class, organizationId, conversationId, userId);
        return Boolean.TRUE.equals(found);
    }

    public Conversation createDirect(
            UUID organizationId, UUID creatorId, UUID recipientId) {

        // PostgreSQL determines UUID ordering to match the database CHECK constraint.
        // Java UUID.compareTo uses signed long comparisons and may disagree.


        return jdbc.queryForObject("""
            INSERT INTO projectflow.chat_conversations
                (organization_id, kind, created_by,
                 direct_user_low, direct_user_high)
            VALUES (
                ?, 'DIRECT', ?,
                LEAST(?::uuid, ?::uuid),
                GREATEST(?::uuid, ?::uuid)
            )
            ON CONFLICT (organization_id, direct_user_low, direct_user_high)
                WHERE kind = 'DIRECT'
            DO UPDATE SET direct_user_low = EXCLUDED.direct_user_low
            RETURNING id, organization_id, kind, name, created_at
            """,
            (rs, row) -> new Conversation(
                rs.getObject("id", UUID.class),
                rs.getObject("organization_id", UUID.class),
                rs.getString("kind"),
                rs.getString("name"),
                rs.getObject("created_at", OffsetDateTime.class)
            ),
            organizationId, creatorId,
            creatorId, recipientId, creatorId, recipientId
        );
    }

    public void addParticipant(UUID organizationId, UUID conversationId, UUID userId) {
        jdbc.update("""
            INSERT INTO projectflow.chat_participants
                (organization_id, conversation_id, user_id)
            VALUES (?, ?, ?)
            ON CONFLICT (conversation_id, user_id) DO NOTHING
            """, organizationId, conversationId, userId);
    }

    public List<Conversation> conversations(UUID organizationId, UUID userId) {
        return jdbc.query("""
            SELECT c.id, c.organization_id, c.kind, c.name, c.created_at
            FROM projectflow.chat_conversations c
            JOIN projectflow.chat_participants p
              ON p.conversation_id = c.id
             AND p.organization_id = c.organization_id
            WHERE c.organization_id = ?
              AND p.user_id = ?
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT 100
            """,
            (rs, row) -> new Conversation(
                rs.getObject("id", UUID.class),
                rs.getObject("organization_id", UUID.class),
                rs.getString("kind"),
                rs.getString("name"),
                rs.getObject("created_at", OffsetDateTime.class)
            ),
            organizationId, userId
        );
    }

    public Message sendMessage(
            UUID organizationId,
            UUID conversationId,
            UUID senderId,
            String body
    ) {
        return jdbc.queryForObject("""
            INSERT INTO projectflow.chat_messages
                (organization_id, conversation_id, sender_id, body)
            VALUES (?, ?, ?, ?)
            RETURNING id, conversation_id, sender_id, body, created_at
            """,
            (rs, row) -> new Message(
                rs.getObject("id", UUID.class),
                rs.getObject("conversation_id", UUID.class),
                rs.getObject("sender_id", UUID.class),
                rs.getString("body"),
                rs.getObject("created_at", OffsetDateTime.class)
            ),
            organizationId, conversationId, senderId, body
        );
    }

    public List<Message> messages(UUID organizationId, UUID conversationId) {
        return jdbc.query("""
            SELECT m.id, m.conversation_id, m.sender_id, m.body, m.created_at
            FROM projectflow.chat_messages m
            WHERE m.organization_id = ?
              AND m.conversation_id = ?
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT 50
            """,
            (rs, row) -> new Message(
                rs.getObject("id", UUID.class),
                rs.getObject("conversation_id", UUID.class),
                rs.getObject("sender_id", UUID.class),
                rs.getString("body"),
                rs.getObject("created_at", OffsetDateTime.class)
            ),
            organizationId, conversationId
        );
    }
}
