package com.projectflow.backend;

import java.sql.DriverManager;
import java.util.UUID;

import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "logging.level.root=WARN",
    "debug=false",
    "spring.devtools.add-properties=false",
    "app.invitations.mode=development",
    "app.invitations.site-url=http://localhost:3000",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"
})
@AutoConfigureMockMvc
@org.springframework.test.context.ActiveProfiles("dev")
class ChatIntegrationTests {

    private static PostgreSQLContainer container;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) throws Exception {
        // This suite must never accept an external/developer datasource override.
        container = new PostgreSQLContainer("postgres:17-alpine");
        container.start();
        String url = container.getJdbcUrl();
        String username = container.getUsername();
        String password = container.getPassword();

        try (var connection = DriverManager.getConnection(url, username, password);
             var statement = connection.createStatement()) {
            statement.execute("CREATE SCHEMA IF NOT EXISTS auth");
            statement.execute("""
                CREATE TABLE IF NOT EXISTS auth.users (
                    id UUID PRIMARY KEY,
                    email TEXT,
                    email_confirmed_at TIMESTAMPTZ
                )
                """);
        }

        final String jdbcUrl = url;
        final String user = username;
        final String secret = password;

        registry.add("spring.datasource.url", () -> jdbcUrl);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> secret);
    }

    @AfterAll
    static void stopDatabase() {
        if (container != null) container.stop();
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;

    private UUID owner;
    private UUID member;
    private UUID admin;
    private UUID outsider;
    private UUID organization;

    private RequestPostProcessor as(UUID user) {
        return jwt().jwt(token -> token.subject(user.toString()).expiresAt(java.time.Instant.now().plusSeconds(120)));
    }

    private UUID createUser(String name) {
        UUID id = UUID.randomUUID();

        jdbc.update("""
            INSERT INTO auth.users (id, email, email_confirmed_at)
            VALUES (?, ?, NOW())
            """, id, name + "@example.test");

        jdbc.update("""
            INSERT INTO projectflow.app_users (id, full_name)
            VALUES (?, ?)
            """, id, name);

        return id;
    }

    private void addMember(UUID user, String role) {
        jdbc.update("""
            INSERT INTO projectflow.organization_memberships
                (organization_id, user_id, role)
            VALUES (?, ?, ?)
            """, organization, user, role);
    }

    @BeforeEach
    void reset() {
        jdbc.execute("""
            TRUNCATE projectflow.organizations,
                     projectflow.app_users,
                     auth.users CASCADE
            """);

        owner = createUser("owner");
        member = createUser("member");
        admin = createUser("admin");
        outsider = createUser("outsider");

        organization = UUID.randomUUID();

        jdbc.update("""
            INSERT INTO projectflow.organizations
                (id, name, slug, created_by)
            VALUES (?, 'Chat Test', ?, ?)
            """, organization, organization.toString(), owner);

        addMember(owner, "OWNER");
        addMember(member, "MEMBER");
        addMember(admin, "ADMIN");
    }

    private String chats() {
        return "/api/v1/organizations/" + organization + "/chats";
    }

    private UUID startDm(UUID sender, UUID recipient) throws Exception {
        mvc.perform(post(chats() + "/direct")
                .with(as(sender))
                .contentType("application/json")
                .content("{\"recipientId\":\"" + recipient + "\"}"))
                .andExpect(status().isCreated());

        return jdbc.queryForObject("""
            SELECT c.id
            FROM projectflow.chat_conversations c
            WHERE c.organization_id = ?
              AND c.kind = 'DIRECT'
              AND c.direct_user_low = LEAST(?::uuid, ?::uuid)
              AND c.direct_user_high = GREATEST(?::uuid, ?::uuid)
            """,
            UUID.class,
            organization,
            sender, recipient, sender, recipient
        );
    }

    @Test
    void membersCanCreateAndReusePrivateConversations() throws Exception {
        UUID first = startDm(owner, member);
        UUID second = startDm(member, owner);

        assertEquals(first, second);

        Integer count = jdbc.queryForObject("""
            SELECT COUNT(*)
            FROM projectflow.chat_conversations
            WHERE organization_id = ?
            """, Integer.class, organization);

        assertEquals(1, count);
    }

    @Test
    void participantsCanSendAndReadMessages() throws Exception {
        UUID conversation = startDm(owner, member);

        mvc.perform(post(chats() + "/" + conversation + "/messages")
                .with(as(owner))
                .contentType("application/json")
                .content("{\"body\":\"Hello ProjectFlow!\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.body").value("Hello ProjectFlow!"));

        mvc.perform(get(chats() + "/" + conversation + "/messages")
                .with(as(member)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].body").value("Hello ProjectFlow!"));
    }

    @Test
    void adminsCannotReadPrivateMessagesWithoutParticipation() throws Exception {
        UUID conversation = startDm(owner, member);

        mvc.perform(get(chats() + "/" + conversation + "/messages")
                .with(as(admin)))
                .andExpect(status().isNotFound());

        mvc.perform(post(chats() + "/" + conversation + "/messages")
                .with(as(admin))
                .contentType("application/json")
                .content("{\"body\":\"Unauthorized\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void outsidersCannotAccessOrganizationChat() throws Exception {
        UUID conversation = startDm(owner, member);

        mvc.perform(get(chats()).with(as(outsider)))
                .andExpect(status().isNotFound());

        mvc.perform(get(chats() + "/" + conversation + "/messages")
                .with(as(outsider)))
                .andExpect(status().isNotFound());

        mvc.perform(post(chats() + "/direct")
                .with(as(outsider))
                .contentType("application/json")
                .content("{\"recipientId\":\"" + member + "\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void removedMembersCannotContinueMessaging() throws Exception {
        UUID conversation = startDm(owner, member);
        mvc.perform(post(chats() + "/" + conversation + "/messages")
                .with(as(member)).contentType("application/json")
                .content("{\"body\":\"Retain my earlier message\"}"))
                .andExpect(status().isCreated());

        jdbc.update("""
            DELETE FROM projectflow.organization_memberships
            WHERE organization_id = ? AND user_id = ?
            """, organization, member);

        mvc.perform(post(chats() + "/" + conversation + "/messages")
                .with(as(member))
                .contentType("application/json")
                .content("{\"body\":\"Should not send\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(get(chats() + "/" + conversation + "/messages").with(as(member)))
                .andExpect(status().isNotFound());
        mvc.perform(get(chats() + "/" + conversation + "/messages").with(as(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].body").value("Retain my earlier message"));
    }

    @Test
    void rejectsEmptyMessagesAndSelfMessaging() throws Exception {
        UUID conversation = startDm(owner, member);

        mvc.perform(post(chats() + "/" + conversation + "/messages")
                .with(as(owner))
                .contentType("application/json")
                .content("{\"body\":\"   \"}"))
                .andExpect(status().isBadRequest());

        mvc.perform(post(chats() + "/direct")
                .with(as(owner))
                .contentType("application/json")
                .content("{\"recipientId\":\"" + owner + "\"}"))
                .andExpect(status().isBadRequest());
    }
    @Autowired com.projectflow.backend.chat.ChatService workspace;
    @Autowired com.projectflow.backend.chat.ChatEvents events;
    private final tools.jackson.databind.ObjectMapper json=new tools.jackson.databind.ObjectMapper();
    private UUID channel(String visibility) throws Exception {
        var response=mvc.perform(post(chats()+"/channels").with(as(owner)).contentType("application/json")
            .content("{\"name\":\"Planning\",\"description\":\"Team discussion\",\"visibility\":\""+visibility+"\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse();
        return UUID.fromString(json.readTree(response.getContentAsString()).get("id").asText());
    }
    @Test void normalizedMemberSearchIsScopedLiteralAndSupportsDuplicateNames() throws Exception {
        jdbc.update("UPDATE projectflow.app_users SET full_name='Ada   Lovelace' WHERE id IN (?,?)",owner,member);
        mvc.perform(get("/api/v1/organizations/"+organization+"/members").param("q","  ADA   love  ").with(as(owner)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(2)).andExpect(jsonPath("$.items.length()").value(2));
        mvc.perform(get("/api/v1/organizations/"+organization+"/members").param("q","%").with(as(owner)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(0));
        mvc.perform(get("/api/v1/organizations/"+organization+"/members").param("q","Ada").with(as(outsider))).andExpect(status().isNotFound());
    }
    @Test void directLabelsPreviewIdempotencyUnreadAndNotificationsPersist() throws Exception {
        UUID c=startDm(owner,member),key=UUID.randomUUID();
        var first=workspace.send(organization,c,owner,"Hello",key,null,java.util.List.of());
        var replay=workspace.send(organization,c,owner,"Hello",key,null,java.util.List.of());assertEquals(first.id(),replay.id());
        assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.send(organization,c,owner,"Different",key,null,java.util.List.of()));
        mvc.perform(get(chats()).with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$[0].displayName").value("owner"))
            .andExpect(jsonPath("$[0].preview").value("Hello")).andExpect(jsonPath("$[0].unreadCount").value(1));
        mvc.perform(get("/api/v1/organizations/"+organization+"/notifications").with(as(member)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].kind").value("CHAT_MESSAGE"));
        mvc.perform(get("/api/v1/organizations/"+organization+"/notifications/unread-count").with(as(owner)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(0));
        workspace.read(organization,c,member,first.id());
        assertEquals(0,workspace.list(organization,member).getFirst().unreadCount());
        workspace.send(organization,c,owner,"Another",UUID.randomUUID(),null,java.util.List.of());
        workspace.read(organization,c,member,first.id());assertEquals(1,workspace.list(organization,member).getFirst().unreadCount());
        mvc.perform(patch("/api/v1/organizations/"+organization+"/notifications/read-all").with(as(member))).andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/organizations/"+organization+"/notifications/unread-count").with(as(member))).andExpect(jsonPath("$.count").value(0));
        assertEquals(1,workspace.list(organization,member).getFirst().unreadCount()); // notification read != message read
    }
    @Test void publicAndPrivateChannelsRespectParticipationAndManagers() throws Exception {
        UUID pub=channel("PUBLIC"),priv=channel("PRIVATE");
        mvc.perform(get(chats()).param("browse","true").with(as(member))).andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(pub.toString()));
        mvc.perform(get(chats()+"/"+pub+"/messages").with(as(member))).andExpect(status().isNotFound());
        mvc.perform(post(chats()+"/"+pub+"/join").with(as(member))).andExpect(status().isOk());
        mvc.perform(patch(chats()+"/"+pub).with(as(member)).contentType("application/json").content("{\"name\":\"No\",\"description\":\"\",\"archive\":false}")).andExpect(status().isForbidden());
        mvc.perform(post(chats()+"/"+priv+"/join").with(as(admin))).andExpect(status().isNotFound());
        mvc.perform(post(chats()+"/"+priv+"/members").with(as(owner)).contentType("application/json").content("{\"userId\":\""+member+"\"}")).andExpect(status().isNoContent());
        mvc.perform(get(chats()+"/"+priv+"/members").with(as(member))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2));
        mvc.perform(delete(chats()+"/"+priv+"/members/"+member).with(as(owner))).andExpect(status().isNoContent());
        mvc.perform(get(chats()+"/"+priv+"/messages").with(as(member))).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/organizations/"+organization+"/notifications").with(as(member))).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(post(chats()+"/"+pub+"/leave").with(as(member))).andExpect(status().isNoContent());
        mvc.perform(get(chats()+"/"+pub+"/messages").with(as(member))).andExpect(status().isNotFound());
        mvc.perform(patch(chats()+"/"+pub).with(as(owner)).contentType("application/json").content("{\"name\":\"Archived planning\",\"description\":\"Kept history\",\"archive\":true}")).andExpect(status().isOk());
        mvc.perform(post(chats()+"/"+pub+"/messages").with(as(owner)).contentType("application/json").content("{\"body\":\"No\"}")).andExpect(status().isConflict());
    }
    @Test void repliesMentionsReactionsAndVersionedSoftDeletionAreAuthorized() throws Exception {
        UUID c=channel("PRIVATE");workspace.membership(organization,c,owner,member,false);
        var parent=workspace.send(organization,c,member,"Question",UUID.randomUUID(),null,java.util.List.of());
        var reply=workspace.send(organization,c,owner,"Answer @member",UUID.randomUUID(),parent.id(),java.util.List.of(member,owner));
        assertEquals(parent.id(),reply.replyTo());assertEquals("Question",reply.replyBody());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications WHERE message_id=? AND recipient_id=?",Integer.class,reply.id(),member));
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications WHERE message_id=? AND recipient_id=?",Integer.class,reply.id(),owner));
        assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.send(organization,c,owner,"Invalid",UUID.randomUUID(),null,java.util.List.of(outsider)));
        UUID other=startDm(owner,admin);assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.send(organization,other,owner,"Invalid reply",UUID.randomUUID(),parent.id(),java.util.List.of()));
        workspace.reaction(organization,c,member,reply.id(),"👍",false);var again=workspace.reaction(organization,c,member,reply.id(),"👍",false);assertEquals(1,again.reactions().getFirst().count());
        assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.edit(organization,c,member,reply.id(),"Spoof",1,false));
        var edited=workspace.edit(organization,c,owner,reply.id(),"Edited",1,false);assertEquals(2,edited.version());assertNotNull(edited.editedAt());
        assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.edit(organization,c,owner,reply.id(),"Stale",1,false));
        var deleted=workspace.edit(organization,c,owner,reply.id(),null,2,true);assertNull(deleted.body());assertNotNull(deleted.deletedAt());assertTrue(deleted.reactions().isEmpty());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.chat_messages WHERE id=?",Integer.class,reply.id()));
        assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.messages(organization,c,outsider));
    }
    @Test void searchAndKeysetHistoryReturnNoDuplicatesAndDefaultIsIdempotent() throws Exception {
        UUID a=workspace.defaultChannel(organization,owner).id(),b=workspace.defaultChannel(organization,owner).id();assertEquals(a,b);
        UUID c=startDm(owner,member);
        for(int i=0;i<55;i++)workspace.send(organization,c,owner,i%10==0?"needle "+i:"line "+i,UUID.randomUUID(),null,java.util.List.of());
        var newest=workspace.messages(organization,c,member);assertEquals(50,newest.size());
        var older=workspace.messages(organization,c,member,newest.getLast().id(),"");assertEquals(5,older.size());
        var ids=new java.util.HashSet<UUID>();newest.forEach(x->assertTrue(ids.add(x.id())));older.forEach(x->assertTrue(ids.add(x.id())));
        assertEquals(6,workspace.messages(organization,c,member,null,"NEEDLE").size());
        assertThrows(com.projectflow.backend.api.ApiException.class,()->workspace.messages(organization,c,member,UUID.randomUUID(),""));
    }
    @Test void concurrentRetriesPersistOneMessageAndOneNotification() throws Exception {
        UUID c=startDm(owner,member),key=UUID.randomUUID();
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->workspace.send(organization,c,owner,"Concurrent",key,null,java.util.List.of()));
            var b=pool.submit(()->workspace.send(organization,c,owner,"Concurrent",key,null,java.util.List.of()));
            assertEquals(a.get().id(),b.get().id());
        }
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.chat_messages WHERE conversation_id=?",Integer.class,c));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications WHERE conversation_id=?",Integer.class,c));
    }
    @Test void streamAuthenticationExpiryLimitsAndRevocationAreChecked() throws Exception {
        mvc.perform(get(chats()+"/events")).andExpect(status().isUnauthorized());
        mvc.perform(get(chats()+"/events").with(as(outsider))).andExpect(status().isNotFound());
        assertThrows(com.projectflow.backend.api.ApiException.class,()->events.subscribe(organization,owner,java.time.Instant.now().minusSeconds(1)));
        try {
            for(int i=0;i<4;i++)events.subscribe(organization,owner,java.time.Instant.now().plusSeconds(60));
            assertThrows(com.projectflow.backend.api.ApiException.class,()->events.subscribe(organization,owner,java.time.Instant.now().plusSeconds(60)));
            jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,owner);
            events.publish();
            assertThrows(com.projectflow.backend.api.ApiException.class,()->events.subscribe(organization,owner,java.time.Instant.now().plusSeconds(60)));
        } finally { events.stop(); }
    }

    @Test void authorizedStreamEmitsOnlyInvalidationAndScopedTyping() throws Exception {
        UUID c=startDm(owner,member);workspace.send(organization,c,owner,"PRIVATE_BODY_NOT_IN_EVENTS",UUID.randomUUID(),null,java.util.List.of());
        var result=mvc.perform(get(chats()+"/events").with(as(owner))).andExpect(status().isOk()).andExpect(request().asyncStarted()).andReturn();
        try {
            events.typing(organization,c,member);events.publish();
            String wire=result.getResponse().getContentAsString();assertTrue(wire.contains("event:change"));assertTrue(wire.contains("typing"));assertFalse(wire.contains("PRIVATE_BODY_NOT_IN_EVENTS"));
            assertThrows(com.projectflow.backend.api.ApiException.class,()->events.typing(organization,c,admin));
            jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",organization,owner);events.publish();
            assertDoesNotThrow(()->result.getAsyncResult(1000));
        } finally {events.stop();}
    }

}
