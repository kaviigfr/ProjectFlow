package com.projectflow.backend.team;

import com.projectflow.backend.pagination.*;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.organization.OrganizationMember;
import com.projectflow.backend.user.UserService;

@Service
public class TeamService {
    public record Invitation(UUID id, UUID organizationId, String email, String role, OffsetDateTime createdAt,
                             OffsetDateTime expiresAt, OffsetDateTime acceptedAt, OffsetDateTime revokedAt) {}
    public record Created(Invitation invitation, String developmentLink) {
        @Override public String toString() { return "Created[invitation=" + invitation.id() + ", developmentLink=redacted]"; }
    }
    public record Accepted(UUID organizationId) {}
    private record Stored(Invitation invitation, UUID creator) {}
    private final JdbcTemplate jdbc;
    private final UserService users;
    private final InvitationDelivery delivery;
    private final com.projectflow.backend.team.outbox.InvitationOutbox outbox;
    private final org.springframework.transaction.support.TransactionTemplate creationTransaction;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final RowMapper<Stored> MAPPER = (rs, row) -> new Stored(new Invitation(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class), rs.getString("email"), rs.getString("role"),
            rs.getObject("created_at", OffsetDateTime.class), rs.getObject("expires_at", OffsetDateTime.class),
            rs.getObject("accepted_at", OffsetDateTime.class), rs.getObject("revoked_at", OffsetDateTime.class)), rs.getObject("created_by", UUID.class));
    private final com.projectflow.backend.collaboration.CollaborationService collaboration;
    public TeamService(JdbcTemplate jdbc, UserService users, InvitationDelivery delivery, com.projectflow.backend.collaboration.CollaborationService collaboration,
            com.projectflow.backend.team.outbox.InvitationOutbox outbox, org.springframework.transaction.PlatformTransactionManager transactions) {
        this.outbox = outbox;
        this.creationTransaction = new org.springframework.transaction.support.TransactionTemplate(transactions);
        this.jdbc = jdbc; this.users = users; this.delivery = delivery; this.collaboration = collaboration;
    }
    private ApiException error(HttpStatus status, String code) { return new ApiException(status, code, "Team request could not be completed."); }
    private String role(UUID org, UUID user) {
        return jdbc.query("SELECT role FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?",
                (rs, n) -> rs.getString(1), org, user).stream().findFirst().orElse(null);
    }
    private boolean manager(String role) { return "OWNER".equals(role) || "ADMIN".equals(role); }
    private void lock(UUID org) { lock(org, false); }
    private void lock(UUID org, boolean removal) {
        // Normal Team writes use NO KEY UPDATE, compatible with task/project KEY SHARE.
        // Removal uses UPDATE to gate task/member writers before acquiring any child locks.
        if (jdbc.query("SELECT id FROM projectflow.organizations WHERE id = ?" + (removal ? " FOR UPDATE" : " FOR NO KEY UPDATE"), (rs, n) -> rs.getObject(1), org).isEmpty())
            throw error(HttpStatus.NOT_FOUND, "ORGANIZATION_NOT_FOUND");
    }
    private String manage(UUID org, UUID user, boolean write) { return manage(org, user, write, false); }
    private String manage(UUID org, UUID user, boolean write, boolean removal) {
        if (role(org, user) == null) throw error(HttpStatus.NOT_FOUND, "ORGANIZATION_NOT_FOUND");
        if (write) lock(org, removal);
        String role = role(org, user);
        if (!manager(role)) throw error(HttpStatus.FORBIDDEN, "TEAM_FORBIDDEN");
        return role;
    }
    public static String hash(String token) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII))); }
        catch (NoSuchAlgorithmException ex) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public CollectionPage<Invitation> invitations(UUID org, UUID user, CollectionRequest request) {
        manage(org,user,false);
        var scope=new CursorScope("invitations",CursorScope.Order.CREATED_ASC,Map.of("organization",org.toString()));
        var at=(CursorCodec.TimestampPosition)CursorCodec.decode(request.cursor(),scope);
        var args=new ArrayList<Object>();args.add(org);String boundary="";
        if(at!=null){boundary=" AND (created_at,id)>(?,?)";args.add(at.at());args.add(at.id());}
        args.add(request.page().fetchLimit());
        // Explicit response columns: token hashes are not fetched for collection reads.
        var rows=jdbc.query("SELECT id,organization_id,email,role,created_at,expires_at,accepted_at,revoked_at FROM projectflow.organization_invitations WHERE organization_id=?"+boundary+" ORDER BY created_at,id LIMIT ?",
            (r,n)->new Invitation(r.getObject("id",UUID.class),r.getObject("organization_id",UUID.class),r.getString("email"),r.getString("role"),r.getObject("created_at",OffsetDateTime.class),r.getObject("expires_at",OffsetDateTime.class),r.getObject("accepted_at",OffsetDateTime.class),r.getObject("revoked_at",OffsetDateTime.class)),args.toArray());
        return new CollectionPage<>(Page.fromFetched(rows,request.page(),v->CursorCodec.encode(scope,new CursorCodec.TimestampPosition(v.createdAt(),v.id()))),jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_invitations WHERE organization_id=?",Long.class,org));
    }
    @Transactional(propagation = Propagation.NEVER)
    public Created invite(UUID org, UUID user, String email, String requestedRole) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Invitation admission requires no transaction.");
        String preliminaryRole = manage(org, user, false);
        if (!Set.of("ADMIN", "MEMBER").contains(requestedRole) || (!preliminaryRole.equals("OWNER") && !requestedRole.equals("MEMBER")))
            throw error(HttpStatus.FORBIDDEN, "TEAM_FORBIDDEN");
        delivery.requireAvailable();
        var reservation = outbox.prepare();
        return creationTransaction.execute(status -> createInvitation(org, user, email, requestedRole, reservation));
    }
    private Created createInvitation(UUID org, UUID user, String email, String requestedRole,
            com.projectflow.backend.team.outbox.InvitationOutbox.Reservation reservation) {
        String actorRole = manage(org, user, true);
        if (!Set.of("ADMIN", "MEMBER").contains(requestedRole) || (!actorRole.equals("OWNER") && !requestedRole.equals("MEMBER")))
            throw error(HttpStatus.FORBIDDEN, "TEAM_FORBIDDEN");
        String normalized = email.strip().toLowerCase(Locale.ROOT);
        if (!jdbc.query("""
                SELECT 1 FROM projectflow.organization_memberships m JOIN auth.users u ON u.id = m.user_id
                WHERE m.organization_id = ? AND lower(u.email) = ?
                """, (rs, n) -> 1, org, normalized).isEmpty()) throw error(HttpStatus.CONFLICT, "ALREADY_MEMBER");
        var expired = jdbc.query("UPDATE projectflow.organization_invitations SET revoked_at = clock_timestamp() WHERE organization_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= clock_timestamp() RETURNING id",
                (r,n) -> r.getObject(1, UUID.class), org, normalized);
        expired.forEach(id -> outbox.cancel(id, "INVITATION_EXPIRED"));
        if (!jdbc.query("SELECT 1 FROM projectflow.organization_invitations WHERE organization_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL", (rs, n) -> 1, org, normalized).isEmpty())
            throw error(HttpStatus.CONFLICT, "INVITATION_PENDING");
        byte[] bytes = new byte[32]; RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Invitation invitation = jdbc.query("""
                INSERT INTO projectflow.organization_invitations (organization_id, email, role, token_hash, created_by, expires_at)
                VALUES (?, ?, ?, ?, ?, now() + interval '7 days') RETURNING *
                """, MAPPER, org, normalized, requestedRole, hash(token), user).getFirst().invitation();
        try {
            if (reservation != null) { outbox.publish(invitation, user, token, reservation); return new Created(invitation, null); }
            return new Created(invitation, delivery.deliver(normalized, token));
        } finally { Arrays.fill(bytes, (byte) 0); }
    }
    @Transactional
    public void revoke(UUID org, UUID id, UUID user) {
        String actor = manage(org, user, true);
        Stored stored = jdbc.query("SELECT * FROM projectflow.organization_invitations WHERE organization_id = ? AND id = ? FOR UPDATE", MAPPER, org, id)
                .stream().findFirst().orElseThrow(() -> error(HttpStatus.NOT_FOUND, "INVITATION_NOT_FOUND"));
        if (!actor.equals("OWNER") && !stored.invitation().role().equals("MEMBER")) throw error(HttpStatus.FORBIDDEN, "TEAM_FORBIDDEN");
        if (stored.invitation().acceptedAt() != null) throw error(HttpStatus.CONFLICT, "INVITATION_USED");
        jdbc.update("UPDATE projectflow.organization_invitations SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE id = ?", id);
        outbox.cancel(id, "INVITATION_REVOKED");
    }
    @Transactional
    public OrganizationMember changeRole(UUID org, UUID target, UUID actor, String nextRole) {
        String actorRole = manage(org, actor, true);
        String oldRole = role(org, target);
        if (oldRole == null) throw error(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND");
        if (!Set.of("OWNER", "ADMIN", "MEMBER").contains(nextRole)) throw error(HttpStatus.BAD_REQUEST, "INVALID_INPUT");
        if (!actorRole.equals("OWNER")) throw error(HttpStatus.FORBIDDEN, "TEAM_FORBIDDEN");
        protectOwner(org, oldRole, nextRole);
        jdbc.update("UPDATE projectflow.organization_memberships SET role = ? WHERE organization_id = ? AND user_id = ?", nextRole, org, target);
        return jdbc.query("SELECT u.id, u.full_name, m.role FROM projectflow.app_users u JOIN projectflow.organization_memberships m ON m.user_id = u.id WHERE m.organization_id = ? AND u.id = ?",
                (rs, n) -> new OrganizationMember(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)), org, target).getFirst();
    }
    private void protectOwner(UUID org, String oldRole, String nextRole) {
        if ("OWNER".equals(oldRole) && !"OWNER".equals(nextRole)
                && jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships WHERE organization_id = ? AND role = 'OWNER'", Integer.class, org) <= 1)
            throw error(HttpStatus.CONFLICT, "LAST_OWNER");
    }
    @Transactional
    public void remove(UUID org, UUID target, UUID actor) {
        // Organization UPDATE is acquired before task locks or membership deletion.
        String actorRole = manage(org, actor, true, true);
        String targetRole = role(org, target);
        if (targetRole == null) throw error(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND");
        if (!actorRole.equals("OWNER") && !targetRole.equals("MEMBER")) throw error(HttpStatus.FORBIDDEN, "TEAM_FORBIDDEN");
        protectOwner(org, targetRole, null);
        collaboration.memberRemoved(org, target, actor);
        jdbc.update("DELETE FROM projectflow.organization_memberships WHERE organization_id = ? AND user_id = ?", org, target);
    }
    @Transactional
    public Accepted accept(String token, UUID user) {
        // Query only the hash. Plaintext tokens are never SQL parameters or persisted.
        Stored candidate = jdbc.query("SELECT * FROM projectflow.organization_invitations WHERE token_hash = ?", MAPPER, hash(token))
                .stream().findFirst().orElseThrow(() -> error(HttpStatus.NOT_FOUND, "INVITATION_NOT_FOUND"));
        lock(candidate.invitation().organizationId());
        Stored stored = jdbc.query("SELECT * FROM projectflow.organization_invitations WHERE id = ? FOR UPDATE", MAPPER, candidate.invitation().id()).getFirst();
        Invitation invite = stored.invitation();
        // Authoritative Supabase state, not editable JWT metadata or stale email claims.
        boolean verified = !jdbc.query("SELECT 1 FROM auth.users WHERE id = ? AND lower(email) = ? AND email_confirmed_at IS NOT NULL",
                (rs, n) -> 1, user, invite.email()).isEmpty();
        if (!verified) throw error(HttpStatus.FORBIDDEN, "INVITATION_EMAIL_MISMATCH");
        if (invite.acceptedAt() != null) throw error(HttpStatus.CONFLICT, "INVITATION_USED");
        boolean expired = jdbc.queryForObject("SELECT expires_at <= clock_timestamp() FROM projectflow.organization_invitations WHERE id = ?", Boolean.class, invite.id());
        String creatorRole = role(invite.organizationId(), stored.creator());
        if (invite.revokedAt() != null || expired || !manager(creatorRole) || (invite.role().equals("ADMIN") && !"OWNER".equals(creatorRole)))
            throw error(HttpStatus.GONE, "INVITATION_UNAVAILABLE");
        users.profile(user);
        if (role(invite.organizationId(), user) != null) throw error(HttpStatus.CONFLICT, "ALREADY_MEMBER");
        jdbc.update("INSERT INTO projectflow.organization_memberships (organization_id, user_id, role) VALUES (?, ?, ?)", invite.organizationId(), user, invite.role());
        jdbc.update("UPDATE projectflow.organization_invitations SET accepted_at = clock_timestamp(), accepted_by = ? WHERE id = ?", user, invite.id());
        outbox.cancel(invite.id(), "INVITATION_ACCEPTED");
        return new Accepted(invite.organizationId());
    }
}
