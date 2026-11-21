package com.projectflow.backend.organization;

import com.projectflow.backend.pagination.*;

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
    public CollectionPage<OrganizationSummary> list(UUID user, CollectionRequest request) {
        var scope=new CursorScope("organizations",CursorScope.Order.CREATED_ASC,Map.of("user",user.toString()));
        var at=(CursorCodec.TimestampPosition)CursorCodec.decode(request.cursor(),scope);
        var args=new ArrayList<Object>();args.add(user);
        String boundary="";
        if(at!=null){boundary=" AND (o.created_at,o.id)>(?,?)";args.add(at.at());args.add(at.id());}
        args.add(request.page().fetchLimit());
        var rows=jdbc.query("SELECT o.*,m.role AS membership_role FROM projectflow.organizations o JOIN projectflow.organization_memberships m ON m.organization_id=o.id WHERE m.user_id=?"+boundary+" ORDER BY o.created_at,o.id LIMIT ?",
            (rs,n)->OrganizationSummary.from(MAPPER.mapRow(rs,n),rs.getString("membership_role")),args.toArray());
        var page=Page.fromFetched(rows,request.page(),v->CursorCodec.encode(scope,new CursorCodec.TimestampPosition(v.createdAt(),v.id())));
        return new CollectionPage<>(page,jdbc.queryForObject("SELECT count(*) FROM projectflow.organization_memberships WHERE user_id=?",Long.class,user));
    }
    public record Members(List<OrganizationMember> items,String nextCursor,long totalCount,long memberCount,long ownerCount,String q) {}
    private static final RowMapper<OrganizationMember> MEMBER=(rs,n)->new OrganizationMember(rs.getObject("id",UUID.class),rs.getString("full_name"),rs.getString("role"));
    public Members members(UUID org, CollectionRequest request) {
        var scope=new CursorScope("members",CursorScope.Order.NAME_ASC,Map.of("organization",org.toString(),"q",request.query()));
        var at=(CursorCodec.NamePosition)CursorCodec.decode(request.cursor(),scope);
        String from=" FROM projectflow.organization_memberships m JOIN projectflow.app_users u ON u.id=m.user_id WHERE m.organization_id=? AND position(? in lower(regexp_replace(btrim(u.full_name), '[[:space:]]+', ' ', 'g')))>0";
        var args=new ArrayList<Object>(List.of(org,request.query()));String boundary="";
        if(at!=null){boundary=" AND (u.full_name,u.id)>(?,?)";args.add(at.name());args.add(at.id());}
        args.add(request.page().fetchLimit());
        var rows=jdbc.query("SELECT u.id,u.full_name,m.role"+from+boundary+" ORDER BY u.full_name,u.id LIMIT ?",MEMBER,args.toArray());
        var page=Page.fromFetched(rows,request.page(),v->CursorCodec.encode(scope,new CursorCodec.NamePosition(v.fullName(),v.id())));
        long total=jdbc.queryForObject("SELECT count(*)"+from,Long.class,org,request.query());
        return jdbc.queryForObject("SELECT count(*) AS total,count(*) FILTER(WHERE role='OWNER') AS owners FROM projectflow.organization_memberships WHERE organization_id=?",
            (r,n)->new Members(page.items(),page.nextCursor(),total,r.getLong("total"),r.getLong("owners"),request.query()),org);
    }
    public Optional<OrganizationMember> member(UUID org,UUID id) {
        return jdbc.query("SELECT u.id,u.full_name,m.role FROM projectflow.organization_memberships m JOIN projectflow.app_users u ON u.id=m.user_id WHERE m.organization_id=? AND m.user_id=?",MEMBER,org,id).stream().findFirst();
    }
    public Optional<Organization> findForMember(UUID organization, UUID user) {
        return jdbc.query("""
                SELECT o.* FROM projectflow.organizations o
                JOIN projectflow.organization_memberships m ON m.organization_id = o.id
                WHERE o.id = ? AND m.user_id = ?
                """, MAPPER, organization, user).stream().findFirst();
    }
}
