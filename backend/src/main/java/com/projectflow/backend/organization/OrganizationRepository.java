package com.projectflow.backend.organization;

import java.util.*;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Repository;

@Repository
public class OrganizationRepository {
    private final JdbcTemplate jdbc;
    private static final RowMapper<Organization> MAPPER = (rs, row) -> new Organization(
            rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("slug"),
            rs.getObject("created_by", UUID.class), rs.getObject("created_at", java.time.OffsetDateTime.class),
            rs.getObject("updated_at", java.time.OffsetDateTime.class));
    public OrganizationRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public Optional<Organization> create(UUID creator, String name, String slug) {
        return jdbc.query("""
                INSERT INTO projectflow.organizations (name, slug, created_by) VALUES (?, ?, ?)
                ON CONFLICT (slug) DO NOTHING RETURNING *
                """, MAPPER, name, slug, creator).stream().findFirst();
    }
    public void addOwner(UUID organization, UUID user) {
        jdbc.update("INSERT INTO projectflow.organization_memberships (organization_id, user_id, role) VALUES (?, ?, 'OWNER')",
                organization, user);
    }
    public List<OrganizationSummary> list(UUID user) {
        return jdbc.query("""
                SELECT o.*, m.role AS membership_role FROM projectflow.organizations o
                JOIN projectflow.organization_memberships m ON m.organization_id = o.id
                WHERE m.user_id = ? ORDER BY o.created_at, o.id
                """, (rs, row) -> OrganizationSummary.from(MAPPER.mapRow(rs, row), rs.getString("membership_role")), user);
    }
    public List<OrganizationMember> members(UUID organization) {
        return jdbc.query("""
                SELECT u.id, u.full_name, m.role FROM projectflow.organization_memberships m
                JOIN projectflow.app_users u ON u.id = m.user_id
                WHERE m.organization_id = ? ORDER BY u.full_name, u.id
                """, (rs, row) -> new OrganizationMember(rs.getObject("id", UUID.class), rs.getString("full_name"), rs.getString("role")), organization);
    }
    public Optional<Organization> findForMember(UUID organization, UUID user) {
        return jdbc.query("""
                SELECT o.* FROM projectflow.organizations o
                JOIN projectflow.organization_memberships m ON m.organization_id = o.id
                WHERE o.id = ? AND m.user_id = ?
                """, MAPPER, organization, user).stream().findFirst();
    }
}
