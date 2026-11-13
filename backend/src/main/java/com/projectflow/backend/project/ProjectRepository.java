package com.projectflow.backend.project;

import com.projectflow.backend.pagination.*;

import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Repository;

@Repository
public class ProjectRepository {
    private final JdbcTemplate jdbc;
    private static final RowMapper<Project> MAPPER = (rs, row) -> new Project(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class),
            rs.getString("name"), rs.getString("description"), ProjectStatus.valueOf(rs.getString("status")),
            rs.getObject("created_by", UUID.class), rs.getObject("created_at", OffsetDateTime.class),
            rs.getObject("updated_at", OffsetDateTime.class));

    public ProjectRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public Optional<String> membershipRole(UUID organization, UUID user, boolean lock) {
        // Write order: organization KEY SHARE -> membership SHARE -> project/task locks.
        // Removal takes organization UPDATE before touching tasks/membership, preventing
        // membership/task cycles without serializing normal writers or invitation delivery.
        if (lock && jdbc.query("""
                SELECT o.id FROM projectflow.organizations o
                JOIN projectflow.organization_memberships m ON m.organization_id=o.id
                WHERE o.id=? AND m.user_id=? FOR KEY SHARE OF o
                """, (rs, row) -> rs.getObject(1, UUID.class), organization, user).isEmpty()) return Optional.empty();
        // Hold write authorization until commit; concurrent role updates/revocations must wait.
        return jdbc.query("""
                SELECT role FROM projectflow.organization_memberships
                WHERE organization_id = ? AND user_id = ?
                """ + (lock ? " FOR SHARE" : ""), (rs, row) -> rs.getString("role"), organization, user)
                .stream().findFirst();
    }

    public Project create(UUID organization, UUID user, String name, String description, ProjectStatus status) {
        return jdbc.query("""
                INSERT INTO projectflow.projects (organization_id, name, description, status, created_by)
                VALUES (?, ?, ?, ?, ?) RETURNING *
                """, MAPPER, organization, name, description, status.name(), user).getFirst();
    }

    public CollectionPage<Project> list(UUID org,CollectionRequest request) {
        var scope=new CursorScope("projects",CursorScope.Order.CREATED_ASC,Map.of("organization",org.toString()));
        var at=(CursorCodec.TimestampPosition)CursorCodec.decode(request.cursor(),scope);
        var args=new ArrayList<Object>();args.add(org);String boundary="";
        if(at!=null){boundary=" AND (created_at,id)>(?,?)";args.add(at.at());args.add(at.id());}
        args.add(request.page().fetchLimit());
        var rows=jdbc.query("SELECT * FROM projectflow.projects WHERE organization_id=?"+boundary+" ORDER BY created_at,id LIMIT ?",MAPPER,args.toArray());
        return new CollectionPage<>(Page.fromFetched(rows,request.page(),v->CursorCodec.encode(scope,new CursorCodec.TimestampPosition(v.createdAt(),v.id()))),jdbc.queryForObject("SELECT count(*) FROM projectflow.projects WHERE organization_id=?",Long.class,org));
    }

    public Optional<Project> find(UUID organization, UUID project) {
        return jdbc.query("SELECT * FROM projectflow.projects WHERE organization_id = ? AND id = ?",
                MAPPER, organization, project).stream().findFirst();
    }

    public Optional<Project> update(UUID organization, UUID project, UpdateProjectRequest request) {
        // A single partial UPDATE preserves omitted fields even under concurrent independent edits.
        return jdbc.query("""
                UPDATE projectflow.projects SET name = COALESCE(?, name),
                    description = CASE WHEN ? THEN ? ELSE description END,
                    status = COALESCE(?, status), updated_at = clock_timestamp()
                WHERE organization_id = ? AND id = ? RETURNING *
                """, MAPPER, request.name() == null ? null : request.name().strip(),
                request.descriptionProvided(), request.description(),
                request.status() == null ? null : request.status().name(), organization, project).stream().findFirst();
    }
}
