package com.projectflow.backend;

import java.sql.DriverManager;
import org.slf4j.LoggerFactory;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import com.projectflow.backend.team.*;
import com.projectflow.backend.team.outbox.*;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.*;
import org.testcontainers.postgresql.PostgreSQLContainer;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"logging.level.root=WARN","spring.devtools.add-properties=false",
    "app.invitations.mode=webhook","app.invitations.site-url=https://app.example.test",
    "app.invitations.webhook-url=https://delivery.example.test/mail","app.invitations.webhook-secret=ephemeral-test-provider",
    "app.invitations.profile-id=profile-1","app.invitations.outbox.worker-enabled=false",
    "spring.security.oauth2.resourceserver.jwt.issuer-uri=https://test.supabase.co/auth/v1",
    "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:1/jwks"})
@AutoConfigureMockMvc
class InvitationOutboxIntegrationTests {
    private static final byte[] KEY=new byte[32];
    static { new SecureRandom().nextBytes(KEY); }
    private static final String KEY_ID=InvitationOutboxConfiguration.fingerprint(KEY);
    private static PostgreSQLContainer container;
    @DynamicPropertySource static void database(DynamicPropertyRegistry properties) throws Exception {
        // No external DB override: this fixture can only create a disposable local container.
        container=new PostgreSQLContainer("postgres:17-alpine"); container.start();
        try(var connection=DriverManager.getConnection(container.getJdbcUrl(),container.getUsername(),container.getPassword());var sql=connection.createStatement()) {
            sql.execute("CREATE SCHEMA auth"); sql.execute("CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ)");
        }
        properties.add("spring.datasource.url",container::getJdbcUrl); properties.add("spring.datasource.username",container::getUsername); properties.add("spring.datasource.password",container::getPassword);
        properties.add("app.invitations.outbox.active-key-id",()->KEY_ID);
        properties.add("app.invitations.outbox.keys-json",()->"{\""+KEY_ID+"\":\""+Base64.getEncoder().encodeToString(KEY)+"\"}");
    }
    @AfterAll static void close() { if(container!=null) container.stop(); }
    @Autowired TeamService team;
    @Autowired InvitationOutbox outbox;
    @Autowired InvitationOutboxConfiguration config;
    @MockitoSpyBean InvitationTokenCipher cipher;
    @MockitoBean InvitationWebhookTransport transport;
    @Autowired InvitationOutboxWorker worker;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager manager;
    @Autowired MockMvc mvc;
    @Autowired io.micrometer.core.instrument.MeterRegistry metrics;
    UUID owner,invitee,outsider,org,otherOrg;
    @BeforeEach void reset() {
        jdbc.execute("TRUNCATE projectflow.organizations,projectflow.app_users,auth.users CASCADE");
        owner=user("owner@example.test"); invitee=user("invitee@example.test"); outsider=user("outsider@example.test");
        org=organization(owner); otherOrg=organization(outsider);
        when(transport.send(any(),any(),any(),any())).thenReturn(DeliveryOutcome.accepted());
    }
    UUID user(String email) {
        UUID id=UUID.randomUUID(); jdbc.update("INSERT INTO auth.users VALUES (?,?,now())",id,email);
        jdbc.update("INSERT INTO projectflow.app_users(id,full_name) VALUES (?,?)",id,email); return id;
    }
    UUID organization(UUID user) {
        UUID id=UUID.randomUUID(); jdbc.update("INSERT INTO projectflow.organizations(id,name,slug,created_by) VALUES (?,'Fixture',?,?)",id,id.toString(),user);
        jdbc.update("INSERT INTO projectflow.organization_memberships(organization_id,user_id,role) VALUES (?,?,'OWNER')",id,user); return id;
    }
    TeamService.Created invite() { return team.invite(org,owner,"invitee@example.test","MEMBER"); }
    Map<String,Object> job(UUID invitation) { return jdbc.queryForMap("SELECT * FROM projectflow.invitation_delivery_outbox WHERE invitation_id=?",invitation); }
    String state(UUID invitation) { return (String)job(invitation).get("state"); }
    long count(String table) { return jdbc.queryForObject("SELECT count(*) FROM projectflow."+table,Long.class); }
    void expireLease(InvitationOutbox.Claim claim) {
        jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET updated_at=created_at,lease_until=clock_timestamp() WHERE id=?",claim.id());
    }
    void due() { jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET next_attempt_at=clock_timestamp() WHERE state='RETRY'"); }
    @Test void creationCommitsAtomicEncryptedJobAndUnchanged201() throws Exception {
        mvc.perform(post("/api/v1/organizations/"+org+"/invitations").with(jwt().jwt(j->j.subject(owner.toString())))
            .contentType("application/json").content("{\"email\":\"INVITEE@example.test\",\"role\":\"MEMBER\"}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.developmentLink").isEmpty()).andExpect(jsonPath("$.invitation.email").value("invitee@example.test"))
            .andExpect(jsonPath("$.invitation.tokenHash").doesNotExist());
        assertEquals(1,count("organization_invitations")); assertEquals(1,count("invitation_delivery_outbox"));
        var claim=outbox.claim(1).getFirst();
        try(var payload=outbox.preflight(claim)) {
            String token=cipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext);
            assertEquals(43,token.length()); assertEquals(59,payload.ciphertext.length);
            assertFalse(jdbc.queryForMap("SELECT * FROM projectflow.organization_invitations").toString().contains(token));
            assertFalse(new String(payload.ciphertext,java.nio.charset.StandardCharsets.US_ASCII).contains(token));
            assertFalse(payload.toString().contains(token)); assertFalse(payload.metadata.toString().contains(token));
            assertEquals(TeamService.hash(token),payload.metadata.hash());
        }
        verifyNoInteractions(transport);
    }
    @Test void encryptionFailureRollsBackBothRowsButKeepsNonceReservation() {
        long before=count("invitation_outbox_nonces");
        doThrow(new InvitationTokenCipher.CryptoFailure()).when(cipher).encrypt(any(),any(),any());
        var error=assertThrows(com.projectflow.backend.api.ApiException.class,this::invite);
        assertFalse(error.toString().contains(Base64.getEncoder().encodeToString(KEY)));
        assertEquals(0,count("organization_invitations")); assertEquals(0,count("invitation_delivery_outbox"));
        assertEquals(before+1,count("invitation_outbox_nonces"));
    }
    @Test void authorizationAllocatesNoNonceAndCannotReadOtherTenant() throws Exception {
        long before=count("invitation_outbox_nonces");
        assertThrows(com.projectflow.backend.api.ApiException.class,()->team.invite(org,outsider,"other@example.test","MEMBER"));
        assertEquals(before,count("invitation_outbox_nonces"));
        var created=invite();
        mvc.perform(delete("/api/v1/organizations/"+otherOrg+"/invitations/"+created.invitation().id()).with(jwt().jwt(j->j.subject(outsider.toString())))).andExpect(status().isNotFound());
        assertEquals("PENDING",state(created.invitation().id()));
    }
    @Test void successfulDeliveryHasNoTransactionOrOrganizationLockAndErasesCiphertext() {
        var created=invite();
        when(transport.send(any(),any(),any(),any())).thenAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            var tx=new TransactionTemplate(manager);
            tx.executeWithoutResult(status->jdbc.queryForObject("SELECT id FROM projectflow.organizations WHERE id=? FOR UPDATE NOWAIT",UUID.class,org));
            assertTrue(call.getArgument(3,String.class).matches("[A-Za-z0-9_-]{43}")); return DeliveryOutcome.accepted();
        });
        worker.deliver(outbox.claim(1).getFirst());
        assertEquals("SUCCEEDED",state(created.invitation().id())); assertNull(job(created.invitation().id()).get("ciphertext"));
        assertNull(job(created.invitation().id()).get("lease_token"));
    }
    @Test void multiInstanceClaimsAreDisjointAndSkipLocked() throws Exception {
        for(int i=0;i<6;i++) team.invite(org,owner,"person"+i+"@example.test","MEMBER");
        try(var pool=Executors.newFixedThreadPool(2)) {
            var start=new CountDownLatch(1);
            Callable<List<InvitationOutbox.Claim>> task=()->{start.await();return outbox.claim(2);};
            var a=pool.submit(task);var b=pool.submit(task);start.countDown();
            var left=a.get(10,TimeUnit.SECONDS);var right=b.get(10,TimeUnit.SECONDS);
            assertEquals(2,left.size());assertEquals(2,right.size());
            var ids=new HashSet<UUID>();left.forEach(c->assertTrue(ids.add(c.id())));right.forEach(c->assertTrue(ids.add(c.id())));
        }
        try(var connection=container.createConnection("")) {
            connection.setAutoCommit(false);
            try(var s=connection.createStatement()) { s.executeQuery("SELECT id FROM projectflow.invitation_delivery_outbox WHERE state='PENDING' FOR UPDATE"); assertTrue(outbox.claim(2).isEmpty()); }
            connection.rollback();
        }
    }
    @Test void expiredLeasesRecoverWithNewFenceAndStaleAckCannotOverwrite() {
        var created=invite();var first=outbox.claim(1).getFirst(); expireLease(first);
        assertFalse(outbox.finish(first,DeliveryOutcome.accepted()));
        outbox.maintain(); assertEquals("RETRY",state(created.invitation().id())); due();
        var second=outbox.claim(1).getFirst();assertNotEquals(first.owner(),second.owner());
        assertFalse(outbox.finish(first,DeliveryOutcome.permanent("HTTP_AUTH")));
        assertTrue(outbox.finish(second,DeliveryOutcome.accepted())); assertEquals("SUCCEEDED",state(created.invitation().id()));
    }
    @Test void crashAfterProviderSuccessResendsStableTokenAndDeliveryId() {
        var created=invite(); var first=outbox.claim(1).getFirst(); String original;
        Set<UUID> deduplicated=new HashSet<>(); AtomicInteger requests=new AtomicInteger();
        when(transport.send(any(),any(),any(),any())).thenAnswer(call->{ requests.incrementAndGet(); deduplicated.add(call.getArgument(1));return DeliveryOutcome.accepted(); });
        try(var payload=outbox.preflight(first)) {
            original=cipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext);
            transport.send(config.activeProfile(),first.id(),payload.metadata.email(),original);
        } // Simulated process loss: deliberately no acknowledgment.
        expireLease(first);outbox.maintain();due();var again=outbox.claim(1).getFirst();assertEquals(first.id(),again.id());
        worker.deliver(again);
        assertEquals(2,requests.get());assertEquals(1,deduplicated.size());
        verify(transport,times(2)).send(any(),eq(first.id()),eq("invitee@example.test"),eq(original));
        assertEquals("SUCCEEDED",state(created.invitation().id()));
    }
    @Test void retriesAreBoundedAndPermanentFailureErasesPayload() {
        var created=invite();when(transport.send(any(),any(),any(),any())).thenReturn(DeliveryOutcome.retry("TIMEOUT"));
        for(int n=1;n<=8;n++) {
            var c=outbox.claim(1).getFirst(); worker.deliver(c);
            assertEquals(n,((Number)job(created.invitation().id()).get("attempt_count")).intValue());
            if(n<8) { assertEquals("RETRY",state(created.invitation().id()));assertNotNull(job(created.invitation().id()).get("ciphertext"));due(); }
        }
        assertEquals("DEAD",state(created.invitation().id()));assertNull(job(created.invitation().id()).get("ciphertext"));assertTrue(outbox.claim(1).isEmpty());
        assertEquals("ATTEMPTS_EXHAUSTED",job(created.invitation().id()).get("last_error_code"));
    }
    @Test void permanentHttpFailureDoesNotRollbackInvitation() {
        var created=invite();when(transport.send(any(),any(),any(),any())).thenReturn(DeliveryOutcome.permanent("HTTP_AUTH"));
        worker.deliver(outbox.claim(1).getFirst());assertEquals("DEAD",state(created.invitation().id()));assertEquals(1,count("organization_invitations"));assertNull(job(created.invitation().id()).get("ciphertext"));
    }
    @Test void revokeAndAcceptCancelWithinTheirTransactions() {
        var created=invite();var claim=outbox.claim(1).getFirst();team.revoke(org,created.invitation().id(),owner);
        assertEquals("CANCELLED",state(created.invitation().id()));worker.deliver(claim);verifyNoInteractions(transport);assertNull(job(created.invitation().id()).get("ciphertext"));
        var second=invite();var c=outbox.claim(1).getFirst();String token;
        try(var payload=outbox.preflight(c)) { token=cipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext); }
        team.accept(token,invitee);assertEquals("CANCELLED",state(second.invitation().id()));assertNull(job(second.invitation().id()).get("ciphertext"));
        assertFalse(outbox.finish(c,DeliveryOutcome.accepted()));
    }
    @Test void expiredOrDemotedInvitationsNeverDispatch() {
        var created=invite();jdbc.update("UPDATE projectflow.organization_invitations SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE id=?",created.invitation().id());
        worker.deliver(outbox.claim(1).getFirst());assertEquals("EXPIRED",state(created.invitation().id()));verifyNoInteractions(transport);
        var next=invite();jdbc.update("UPDATE projectflow.organization_memberships SET role='MEMBER' WHERE organization_id=? AND user_id=?",org,owner);
        worker.deliver(outbox.claim(1).getFirst());assertEquals("CANCELLED",state(next.invitation().id()));verifyNoInteractions(transport);
    }
    @Test void corruptedCiphertextIsTerminalAndNeverLeaksToTransportOrLogs() {
        var created=invite();jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET ciphertext=decode(repeat('00',59),'hex') WHERE invitation_id=?",created.invitation().id());
        worker.deliver(outbox.claim(1).getFirst());verifyNoInteractions(transport);assertEquals("DEAD",state(created.invitation().id()));assertNull(job(created.invitation().id()).get("ciphertext"));
        assertEquals("AEAD_INVALID",job(created.invitation().id()).get("last_error_code"));
    }
    @Test void rotationKeepsOldJobsReadableAndMissingHistoricalKeyPausesClaims() {
        var created=invite();byte[] second=new byte[32];new SecureRandom().nextBytes(second);String b=InvitationOutboxConfiguration.fingerprint(second);
        var env=environment().withProperty("app.invitations.outbox.active-key-id",b)
            .withProperty("app.invitations.outbox.keys-json","{\""+KEY_ID+"\":\""+Base64.getEncoder().encodeToString(KEY)+"\",\""+b+"\":\""+Base64.getEncoder().encodeToString(second)+"\"}");
        var rotated=new InvitationOutboxConfiguration(env);var rotatedCipher=new InvitationTokenCipher(rotated);var store=new InvitationOutbox(jdbc,manager,rotated,rotatedCipher);
        var claim=store.claim(1).getFirst();try(var payload=store.preflight(claim)){assertNotNull(rotatedCipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext));}
        expireLease(claim);store.maintain();due();
        env.withProperty("app.invitations.outbox.keys-json","{\""+b+"\":\""+Base64.getEncoder().encodeToString(second)+"\"}");
        var missing=new InvitationOutboxConfiguration(env);var paused=new InvitationOutbox(jdbc,manager,missing,new InvitationTokenCipher(missing));assertTrue(paused.claim(1).isEmpty());
        assertEquals(1L,paused.summary().get("UNAVAILABLE"));assertEquals("RETRY",state(created.invitation().id()));
        // The 24-hour deadline still erases unreadable ciphertext without the key.
        jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET created_at=now()-interval '2 days',next_attempt_at=now()-interval '2 days',delivery_deadline=now()-interval '1 day' WHERE invitation_id=?",created.invitation().id());
        paused.maintain();assertEquals("DEAD",state(created.invitation().id()));assertNull(job(created.invitation().id()).get("ciphertext"));
    }
    MockEnvironment environment() {
        return new MockEnvironment().withProperty("app.invitations.mode","webhook").withProperty("app.invitations.site-url","https://app.example.test")
            .withProperty("app.invitations.webhook-url","https://delivery.example.test/mail").withProperty("app.invitations.webhook-secret","ephemeral-test-provider").withProperty("app.invitations.profile-id","profile-1");
    }
    @Test void nonceUniquenessAndConsumeOnceSurviveRollbackAndCleanup() {
        long initial=count("invitation_outbox_nonces"); var created=invite();
        assertEquals(initial+1,count("invitation_outbox_nonces"));
        var row=job(created.invitation().id());assertEquals(0,jdbc.update("INSERT INTO projectflow.invitation_outbox_nonces(key_id,nonce) VALUES (?,?) ON CONFLICT DO NOTHING",row.get("key_id"),row.get("nonce")));
        team.revoke(org,created.invitation().id(),owner);
        jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET created_at=now()-interval '40 days',next_attempt_at=now()-interval '40 days',delivery_deadline=now()-interval '39 days',finished_at=now()-interval '31 days' WHERE invitation_id=?",created.invitation().id());
        outbox.maintain();assertEquals(0,count("invitation_delivery_outbox"));assertEquals(initial+1,count("invitation_outbox_nonces"));
        var reservation=outbox.prepare();var tx=new TransactionTemplate(manager);
        assertThrows(com.projectflow.backend.api.ApiException.class,()->tx.executeWithoutResult(status->{outbox.publish(created.invitation(),owner,"a".repeat(43),reservation);throw InvitationOutbox.unavailable();}));
        assertThrows(com.projectflow.backend.api.ApiException.class,()->tx.executeWithoutResult(status->outbox.publish(created.invitation(),owner,"a".repeat(43),reservation)));
    }
    @Test void deletionAndEighthCrashedLeaseCannotResurrect() {
        var created=invite();var claim=outbox.claim(1).getFirst();
        jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET attempt_count=8 WHERE id=?",claim.id());expireLease(claim);outbox.maintain();
        assertEquals("DEAD",state(created.invitation().id()));assertNull(job(created.invitation().id()).get("ciphertext"));
        jdbc.update("DELETE FROM projectflow.organization_invitations WHERE id=?",created.invitation().id());assertFalse(outbox.finish(claim,DeliveryOutcome.accepted()));assertEquals(0,count("invitation_delivery_outbox"));
    }
    @Test void cancellationDuringHttpCannotBeOverwrittenBySuccess() {
        var created=invite();
        when(transport.send(any(),any(),any(),any())).thenAnswer(call->{team.revoke(org,created.invitation().id(),owner);return DeliveryOutcome.accepted();});
        worker.deliver(outbox.claim(1).getFirst());assertEquals("CANCELLED",state(created.invitation().id()));assertNull(job(created.invitation().id()).get("ciphertext"));
    }
    @Test void aggregateMetricsAndLogsContainNoTokenOrProviderSecrets() {
        var created=invite();var claim=outbox.claim(1).getFirst();String token;
        try(var payload=outbox.preflight(claim)){token=cipher.decrypt(payload.metadata,payload.nonce,payload.ciphertext);}
        var logger=(ch.qos.logback.classic.Logger)LoggerFactory.getLogger(InvitationOutboxWorker.class);
        var appender=new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();appender.start();logger.addAppender(appender);
        try {
            when(transport.send(any(),any(),any(),any())).thenReturn(DeliveryOutcome.permanent("HTTP_AUTH"));worker.deliver(claim);worker.maintain();
            assertFalse(appender.list.isEmpty());
            for(var event:appender.list){assertFalse(event.getFormattedMessage().contains(token));assertFalse(event.getFormattedMessage().contains("invitee@example.test"));assertFalse(event.getFormattedMessage().contains("ephemeral-test-provider"));assertFalse(event.getFormattedMessage().contains(Base64.getEncoder().encodeToString(KEY)));assertNull(event.getThrowableProxy());}
            assertEquals(1L,outbox.summary().get("DEAD"));
        } finally {logger.detachAppender(appender);appender.stop();}
    }
    @Test void duplicateCreationRollsBackAndOuterTransactionAdmissionIsRejected() {
        invite();assertThrows(com.projectflow.backend.api.ApiException.class,this::invite);
        assertEquals(1,count("organization_invitations"));assertEquals(1,count("invitation_delivery_outbox"));
        assertThrows(org.springframework.transaction.IllegalTransactionStateException.class,()->new TransactionTemplate(manager).executeWithoutResult(s->team.invite(org,owner,"second@example.test","MEMBER")));
    }

    @Test void gaugesClearWhenStatesDisappearAndSummaryHandlesUnavailableProfiles() {
        var created=invite();worker.maintain();
        assertEquals(1d,metrics.get("projectflow.invitation.outbox").tag("measure","PENDING").gauge().value());
        assertEquals(0L,outbox.summary().get("UNAVAILABLE"));
        team.revoke(org,created.invitation().id(),owner);worker.maintain();
        assertEquals(0d,metrics.get("projectflow.invitation.outbox").tag("measure","PENDING").gauge().value());
        assertEquals(1d,metrics.get("projectflow.invitation.outbox").tag("measure","CANCELLED").gauge().value());
        jdbc.update("DELETE FROM projectflow.invitation_delivery_outbox WHERE invitation_id=?",created.invitation().id());worker.maintain();
        assertEquals(0d,metrics.get("projectflow.invitation.outbox").tag("measure","CANCELLED").gauge().value());
        assertEquals(0L,outbox.summary().get("OLDEST_SECONDS"));
        invite();jdbc.update("UPDATE projectflow.invitation_delivery_outbox SET delivery_profile_id='unavailable-profile' WHERE state='PENDING'");
        assertEquals(1L,outbox.summary().get("UNAVAILABLE"));assertTrue(outbox.claim(1).isEmpty());
        var disabled=new InvitationOutboxConfiguration(new MockEnvironment());
        var store=new InvitationOutbox(jdbc,manager,disabled,new InvitationTokenCipher(disabled));
        assertEquals(1L,store.summary().get("UNAVAILABLE"));
    }

}
