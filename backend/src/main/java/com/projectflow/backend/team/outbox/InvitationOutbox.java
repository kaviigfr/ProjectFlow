package com.projectflow.backend.team.outbox;

import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.*;
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.*;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.team.TeamService;
import com.projectflow.backend.team.outbox.InvitationTokenCipher.Metadata;

/** Explicit JDBC commands; HTTP is deliberately absent from this class. */
@Service
public class InvitationOutbox {
    private static final String LIVE = "('PENDING','RETRY','LEASED')";
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final InvitationOutboxConfiguration config;
    private final InvitationTokenCipher cipher;
    public InvitationOutbox(JdbcTemplate jdbc, PlatformTransactionManager manager, InvitationOutboxConfiguration config, InvitationTokenCipher cipher) {
        this.jdbc = jdbc; this.config = config; this.cipher = cipher;
        tx = new TransactionTemplate(manager); tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED); tx.setTimeout(5);
    }
    private <T> T transaction(Supplier<T> operation) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Outbox boundary requires no transaction.");
        return tx.execute(status -> {
            jdbc.execute("SET LOCAL lock_timeout = '1s'"); jdbc.execute("SET LOCAL statement_timeout = '3s'");
            return operation.get();
        });
    }
    public static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "INVITATION_DELIVERY_UNAVAILABLE", "Invitation delivery is unavailable.");
    }
    /** Consume-once reservation: intentionally survives rollback of the later business transaction. */
    public static final class Reservation {
        private final String key;
        private final byte[] nonce;
        private boolean consumed;
        private Reservation(String key, byte[] nonce) { this.key = key; this.nonce = nonce; }
        private synchronized byte[] consume() { if (consumed) throw unavailable(); consumed = true; return nonce.clone(); }
        @Override public String toString() { return "NonceReservation[redacted]"; }
    }
    public Reservation prepare() {
        if (!config.webhook) return null;
        if (config.key(config.activeKeyId()) == null || config.activeProfile() == null) throw unavailable();
        try {
            return transaction(() -> {
                for (int n = 0; n < 3; n++) {
                    byte[] nonce = new byte[12]; RANDOM.nextBytes(nonce);
                    int inserted = jdbc.update("INSERT INTO projectflow.invitation_outbox_nonces(key_id,nonce) VALUES (?,?) ON CONFLICT DO NOTHING", config.activeKeyId(), nonce);
                    if (inserted == 1) return new Reservation(config.activeKeyId(), nonce);
                }
                throw unavailable();
            });
        } catch (Exception ignored) { throw unavailable(); }
    }
    /** Caller owns the creation transaction and organization lock. */
    public void publish(TeamService.Invitation invitation, UUID creator, String token, Reservation reservation) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Outbox publish requires transaction.");
        try {
            var profile = config.activeProfile();
            OffsetDateTime now = now();
            OffsetDateTime deadline = now.plusHours(24).isBefore(invitation.expiresAt()) ? now.plusHours(24) : invitation.expiresAt();
            UUID job = UUID.randomUUID(); byte[] nonce = reservation.consume();
            var metadata = new Metadata(job, invitation.id(), invitation.organizationId(), creator, invitation.role(), invitation.email(),
                    TeamService.hash(token), invitation.expiresAt(), deadline, reservation.key, profile.id(), profile.digest());
            byte[] encrypted = cipher.encrypt(token, metadata, nonce);
            try {
                jdbc.update("""
                    INSERT INTO projectflow.invitation_delivery_outbox
                    (id,invitation_id,key_id,nonce,ciphertext,delivery_profile_id,delivery_profile_digest,created_at,updated_at,next_attempt_at,delivery_deadline)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?)
                    """, job, invitation.id(), reservation.key, nonce, encrypted, profile.id(), profile.digest(), now, now, now, deadline);
            } finally { Arrays.fill(encrypted, (byte) 0); }
        } catch (Exception ignored) { throw unavailable(); }
    }
    /** Joins revoke/accept/replacement; terminalize and erase within the same transaction. */
    public void cancel(UUID invitation, String reason) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Cancellation requires transaction.");
        terminalByInvitation(invitation, stateFor(reason), reason);
    }
    private void terminalByInvitation(UUID invitation, String state, String reason) {
        jdbc.update("""
            WITH t AS MATERIALIZED (SELECT clock_timestamp() ts)
            UPDATE projectflow.invitation_delivery_outbox j
            SET state=?,ciphertext=NULL,lease_token=NULL,lease_until=NULL,finished_at=t.ts,updated_at=t.ts,last_error_code=?
            FROM t WHERE invitation_id=? AND state IN ('PENDING','RETRY','LEASED')
            """, state, reason, invitation);
    }
    public record Claim(UUID id, UUID invitation, UUID owner) {}
    public List<Claim> claim(int slots) {
        if (!config.webhook || slots <= 0) return List.of();
        return transaction(() -> {
            var args = new ArrayList<Object>();
            String keys = String.join(",", Collections.nCopies(config.keyIds().size(), "?")); args.addAll(config.keyIds());
            var predicates = new ArrayList<String>();
            for (var p : config.profiles()) { predicates.add("(delivery_profile_id=? AND delivery_profile_digest=?)"); args.add(p.id()); args.add(p.digest()); }
            if (keys.isEmpty() || predicates.isEmpty()) return List.of();
            args.add(Math.min(slots, config.concurrency)); args.add(UUID.randomUUID());
            return jdbc.query("""
                WITH t AS MATERIALIZED (SELECT clock_timestamp() ts), candidates AS (
                    SELECT id FROM projectflow.invitation_delivery_outbox,t
                    WHERE state IN ('PENDING','RETRY') AND attempt_count<8
                      AND next_attempt_at<=t.ts AND delivery_deadline>t.ts AND key_id IN (
                """ + keys + ") AND (" + String.join(" OR ", predicates) + """
                    ) ORDER BY next_attempt_at,id LIMIT ? FOR UPDATE OF invitation_delivery_outbox SKIP LOCKED
                ) UPDATE projectflow.invitation_delivery_outbox j
                SET state='LEASED',attempt_count=j.attempt_count+1,lease_token=?,lease_until=t.ts+interval '90 seconds',updated_at=t.ts
                FROM candidates c,t WHERE j.id=c.id RETURNING j.id,j.invitation_id,j.lease_token
                """, (r,n) -> new Claim(r.getObject("id", UUID.class),r.getObject("invitation_id",UUID.class),r.getObject("lease_token",UUID.class)), args.toArray());
        });
    }
    public static final class Payload implements AutoCloseable {
        public final Metadata metadata;
        public final byte[] nonce, ciphertext;
        public final int attempt;
        Payload(Metadata metadata, byte[] nonce, byte[] ciphertext, int attempt) { this.metadata=metadata; this.nonce=nonce; this.ciphertext=ciphertext; this.attempt=attempt; }
        @Override public void close() { Arrays.fill(nonce,(byte)0); Arrays.fill(ciphertext,(byte)0); }
        @Override public String toString() { return "InvitationPayload[redacted]"; }
    }
    public Payload preflight(Claim claim) {
        return transaction(() -> {
            var parents = jdbc.query("SELECT organization_id,created_by FROM projectflow.organization_invitations WHERE id=?", (r,n) -> new UUID[]{r.getObject(1,UUID.class),r.getObject(2,UUID.class)},claim.invitation);
            if (parents.isEmpty()) return null;
            UUID org=parents.getFirst()[0], creator=parents.getFirst()[1];
            if (jdbc.query("SELECT id FROM projectflow.organizations WHERE id=? FOR KEY SHARE",(r,n)->r.getObject(1),org).isEmpty()) return null;
            jdbc.query("SELECT role FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=? FOR SHARE",(r,n)->r.getString(1),org,creator);
            if (jdbc.query("SELECT id FROM projectflow.organization_invitations WHERE id=? AND organization_id=? FOR SHARE",(r,n)->r.getObject(1),claim.invitation,org).isEmpty()) return null;
            var jobs = jdbc.query("SELECT * FROM projectflow.invitation_delivery_outbox WHERE id=? AND invitation_id=? AND state='LEASED' AND lease_token=? AND lease_until>clock_timestamp()+interval '15 seconds' FOR UPDATE",
                    (r,n)->payload(r),claim.id,claim.invitation,claim.owner);
            if (jobs.isEmpty()) return null;
            var payload=jobs.getFirst();
            String invalid=invalidReason(claim.invitation,payload.metadata.deadline());
            if (invalid != null) { terminalByInvitation(claim.invitation,stateFor(invalid),invalid); payload.close(); return null; }
            return payload;
        });
    }
    private Payload payload(ResultSet r) throws SQLException {
        var m = jdbc.queryForObject("SELECT * FROM projectflow.organization_invitations WHERE id=?",(i,n)->new Metadata(
                r.getObject("id",UUID.class),i.getObject("id",UUID.class),i.getObject("organization_id",UUID.class),i.getObject("created_by",UUID.class),i.getString("role"),i.getString("email"),i.getString("token_hash"),
                i.getObject("expires_at",OffsetDateTime.class),r.getObject("delivery_deadline",OffsetDateTime.class),r.getString("key_id"),r.getString("delivery_profile_id"),r.getBytes("delivery_profile_digest")),r.getObject("invitation_id",UUID.class));
        return new Payload(m,r.getBytes("nonce"),r.getBytes("ciphertext"),r.getInt("attempt_count"));
    }
    private String invalidReason(UUID invitation, OffsetDateTime deadline) {
        var rows=jdbc.query("""
            SELECT i.*,m.role creator_role,
              EXISTS(SELECT 1 FROM projectflow.organization_memberships x JOIN auth.users u ON u.id=x.user_id
                     WHERE x.organization_id=i.organization_id AND lower(u.email)=i.email) already_member
            FROM projectflow.organization_invitations i LEFT JOIN projectflow.organization_memberships m
              ON m.organization_id=i.organization_id AND m.user_id=i.created_by WHERE i.id=?
            """,(r,n)-> {
                if (r.getObject("accepted_at")!=null) return "INVITATION_ACCEPTED";
                if (r.getObject("revoked_at")!=null) return "INVITATION_REVOKED";
                if (!r.getObject("expires_at",OffsetDateTime.class).isAfter(now())) return "INVITATION_EXPIRED";
                String role=r.getString("creator_role");
                if (!("OWNER".equals(role)||"ADMIN".equals(role)) || (r.getString("role").equals("ADMIN")&&!"OWNER".equals(role))) return "INVITER_INELIGIBLE";
                if (r.getBoolean("already_member")) return "ALREADY_MEMBER";
                return "VALID";
            },invitation);
        if(rows.isEmpty()) return "INVITATION_REVOKED";
        if(!rows.getFirst().equals("VALID")) return rows.getFirst();
        return deadline.isAfter(now()) ? null : "DELIVERY_DEADLINE";
    }
    private static String stateFor(String reason) {
        return reason.equals("INVITATION_EXPIRED") ? "EXPIRED" : reason.equals("DELIVERY_DEADLINE") ? "DEAD" : "CANCELLED";
    }
    public boolean finish(Claim claim, DeliveryOutcome outcome) {
        return transaction(() -> {
            var rows=jdbc.query("SELECT attempt_count,delivery_deadline FROM projectflow.invitation_delivery_outbox WHERE id=? AND state='LEASED' AND lease_token=? AND lease_until>clock_timestamp() FOR UPDATE",
                    (r,n)->new Object[]{r.getInt(1),r.getObject(2,OffsetDateTime.class)},claim.id,claim.owner);
            if(rows.isEmpty()) return false;
            int attempt=(int)rows.getFirst()[0]; OffsetDateTime deadline=(OffsetDateTime)rows.getFirst()[1];
            if(outcome.success()) return settle(claim,"SUCCEEDED",null,null,false)>0;
            OffsetDateTime next=now().plusSeconds(Math.max(backoffSeconds(attempt),outcome.retryAfterSeconds()));
            if(outcome.retryable()&&attempt<8&&next.isBefore(deadline)) return settle(claim,"RETRY",outcome.code(),next,false)>0;
            return settle(claim,"DEAD",attempt>=8?"ATTEMPTS_EXHAUSTED":outcome.retryable()&&!next.isBefore(deadline)?"DELIVERY_DEADLINE":outcome.code(),null,false)>0;
        });
    }
    private int settle(Claim claim,String state,String code,OffsetDateTime next,boolean recovered) {
        return jdbc.update("""
            WITH t AS MATERIALIZED (SELECT clock_timestamp() ts)
            UPDATE projectflow.invitation_delivery_outbox j SET state=?,last_error_code=?,updated_at=t.ts,
              next_attempt_at=COALESCE(?,j.next_attempt_at),ciphertext=CASE WHEN ?='RETRY' THEN ciphertext ELSE NULL END,
              finished_at=CASE WHEN ?='RETRY' THEN NULL ELSE t.ts END,lease_token=NULL,lease_until=NULL
            FROM t WHERE j.id=? AND j.state='LEASED' AND j.lease_token=? AND
            """+(recovered?"j.lease_until<=t.ts":"j.lease_until>t.ts"),state,code,next,state,state,claim.id,claim.owner);
    }
    public static long backoffSeconds(int attempt) {
        long bound=Math.min(1800,30L << Math.min(7,Math.max(0,attempt-1)));
        return ThreadLocalRandom.current().nextLong(bound/2,bound+1);
    }
    /** Runs even while HTTP workers are disabled or keys are absent. Never locks parents after jobs. */
    public int maintain() {
        return transaction(() -> {
            var rows=jdbc.query("SELECT id,invitation_id,lease_token,state,attempt_count,delivery_deadline FROM projectflow.invitation_delivery_outbox WHERE state IN "+LIVE+" AND (delivery_deadline<=clock_timestamp() OR state='LEASED' AND lease_until<=clock_timestamp()) ORDER BY delivery_deadline,id LIMIT 100 FOR UPDATE SKIP LOCKED",(r,n)->new Object[]{new Claim(r.getObject(1,UUID.class),r.getObject(2,UUID.class),r.getObject(3,UUID.class)),r.getString(4),r.getInt(5),r.getObject(6,OffsetDateTime.class)});
            for(var row:rows) {
                var claim=(Claim)row[0]; var deadline=(OffsetDateTime)row[3]; String invalid=invalidReason(claim.invitation,deadline);
                if(invalid!=null) terminalByInvitation(claim.invitation,stateFor(invalid),invalid);
                else {
                    int attempt=(int)row[2]; OffsetDateTime next=now().plusSeconds(backoffSeconds(attempt));
                    settle(claim,attempt>=8||!next.isBefore(deadline)?"DEAD":"RETRY",attempt>=8?"ATTEMPTS_EXHAUSTED":"LEASE_EXPIRED",next,true);
                }
            }
            jdbc.update("""
                WITH old AS (SELECT id FROM projectflow.invitation_delivery_outbox
                  WHERE finished_at<clock_timestamp()-interval '30 days' ORDER BY finished_at,id LIMIT 100 FOR UPDATE SKIP LOCKED)
                DELETE FROM projectflow.invitation_delivery_outbox j USING old WHERE j.id=old.id
                """);
            return rows.size();
        });
    }
    public Map<String,Long> summary() {
        return transaction(()-> {
            // One SQL snapshot: concurrent enqueue/ack cannot make unavailable counts negative.
            var args=new ArrayList<Object>();
            var profiles=new ArrayList<String>();
            String available="FALSE";
            if(!config.keyIds().isEmpty()&&!config.profiles().isEmpty()) {
                args.addAll(config.keyIds());
                for(var p:config.profiles()) {
                    profiles.add("(delivery_profile_id=? AND delivery_profile_digest=?)");
                    args.add(p.id()); args.add(p.digest());
                }
                available="key_id IN ("+String.join(",",Collections.nCopies(config.keyIds().size(),"?"))+") AND ("+String.join(" OR ",profiles)+")";
            }
            var counts=new LinkedHashMap<String,Long>();
            counts.put("OLDEST_SECONDS",0L); counts.put("UNAVAILABLE",0L);
            jdbc.query("""
                WITH t AS MATERIALIZED (SELECT clock_timestamp() ts)
                SELECT state,count(*) jobs,
                  COALESCE(GREATEST(0,EXTRACT(EPOCH FROM (SELECT ts FROM t)-min(created_at)
                    FILTER (WHERE state IN ('PENDING','RETRY','LEASED')))),0)::bigint oldest_seconds,
                  count(*) FILTER (WHERE state IN ('PENDING','RETRY','LEASED') AND NOT (
                """+available+"""
                  )) unavailable
                FROM projectflow.invitation_delivery_outbox GROUP BY state
                """,(org.springframework.jdbc.core.RowCallbackHandler)r->{
                    counts.put(r.getString("state"),r.getLong("jobs"));
                    counts.merge("OLDEST_SECONDS",r.getLong("oldest_seconds"),Math::max);
                    counts.merge("UNAVAILABLE",r.getLong("unavailable"),Long::sum);
                },args.toArray());
            return counts;
        });
    }
    private OffsetDateTime now() { return jdbc.queryForObject("SELECT clock_timestamp()",OffsetDateTime.class); }
}
