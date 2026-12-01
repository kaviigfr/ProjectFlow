package com.projectflow.backend.collaboration;

import java.time.OffsetDateTime;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.project.ProjectRepository;
import com.projectflow.backend.task.*;


@Service
public class CollaborationService {
    public record Page<T>(List<T> items, String nextCursor) {}
    public record Comment(UUID id, UUID organizationId, UUID taskId, UUID authorId, String authorName, String body, int version,
                          OffsetDateTime createdAt, OffsetDateTime updatedAt, OffsetDateTime deletedAt) {
        @Override public String toString() { return "Comment[id=" + id + ", body=redacted]"; }
    }
    public record Activity(UUID id, UUID organizationId, UUID taskId, UUID actorId, String actorName, String eventType,
                           String fieldName, String beforeValue, String afterValue, UUID commentId, OffsetDateTime createdAt) {}
    public record Notification(UUID id, UUID organizationId, UUID projectId, UUID taskId, String kind, OffsetDateTime createdAt, OffsetDateTime readAt, UUID conversationId, UUID messageId) {}
    public record Unread(long count) {}
    private record Position(OffsetDateTime at, UUID id) {}
    private final JdbcTemplate jdbc;
    private final ProjectRepository projects;
    private final TaskRepository tasks;
    public CollaborationService(JdbcTemplate jdbc, ProjectRepository projects, TaskRepository tasks) { this.jdbc = jdbc; this.projects = projects; this.tasks = tasks; }
    private static final RowMapper<Comment> COMMENTS = (r,n) -> new Comment(r.getObject("id",UUID.class),r.getObject("organization_id",UUID.class),r.getObject("task_id",UUID.class),r.getObject("author_id",UUID.class),r.getString("author_name"),r.getString("body"),r.getInt("version"),r.getObject("created_at",OffsetDateTime.class),r.getObject("updated_at",OffsetDateTime.class),r.getObject("deleted_at",OffsetDateTime.class));
    private static final RowMapper<Activity> ACTIVITIES = (r,n) -> new Activity(r.getObject("id",UUID.class),r.getObject("organization_id",UUID.class),r.getObject("task_id",UUID.class),r.getObject("actor_id",UUID.class),r.getString("actor_name"),r.getString("event_type"),r.getString("field_name"),r.getString("before_value"),r.getString("after_value"),r.getObject("comment_id",UUID.class),r.getObject("created_at",OffsetDateTime.class));
    private static final RowMapper<Notification> NOTIFICATIONS = (r,n) -> new Notification(r.getObject("id",UUID.class),r.getObject("organization_id",UUID.class),r.getObject("project_id",UUID.class),r.getObject("task_id",UUID.class),r.getString("kind"),r.getObject("created_at",OffsetDateTime.class),r.getObject("read_at",OffsetDateTime.class),r.getObject("conversation_id",UUID.class),r.getObject("message_id",UUID.class));
    private ApiException error(HttpStatus status, String code) { return new ApiException(status,code,"Collaboration request could not be completed."); }
    private void member(UUID org, UUID user, boolean lock) { projects.membershipRole(org,user,lock).orElseThrow(() -> error(HttpStatus.NOT_FOUND,"ORGANIZATION_NOT_FOUND")); }
    private Task scope(UUID org, UUID project, UUID task, UUID user, boolean lock) {
        member(org,user,lock);
        projects.find(org,project).orElseThrow(() -> error(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND"));
        return tasks.find(org,project,task,lock).orElseThrow(() -> error(HttpStatus.NOT_FOUND,"TASK_NOT_FOUND"));
    }
    private Position cursor(String cursor) {
        if (cursor == null) return null;
        try {
            if (cursor.length() > 200) throw new IllegalArgumentException();
            String[] parts = new String(Base64.getUrlDecoder().decode(cursor),StandardCharsets.UTF_8).split("\\|",-1);
            if (parts.length != 2) throw new IllegalArgumentException();
            OffsetDateTime at=OffsetDateTime.parse(parts[0]); UUID id=UUID.fromString(parts[1]);
            if (at.getYear()<1 || at.getYear()>9999 || !id.toString().equalsIgnoreCase(parts[1])) throw new IllegalArgumentException();
            return new Position(at,id);
        } catch (RuntimeException ex) { throw error(HttpStatus.BAD_REQUEST,"INVALID_CURSOR"); }
    }
    private int size(int limit) { if (limit < 1 || limit > 50) throw error(HttpStatus.BAD_REQUEST,"INVALID_INPUT"); return limit; }
    private String encode(OffsetDateTime at, UUID id) { return Base64.getUrlEncoder().withoutPadding().encodeToString((at+"|"+id).getBytes(StandardCharsets.UTF_8)); }
    private String after(String alias, Position position, List<Object> args) {
        if (position == null) return "";
        args.add(position.at()); args.add(position.id()); return " AND ("+alias+".created_at, "+alias+".id) < (?, ?)";
    }
    @Transactional(readOnly=true)
    public Page<Comment> comments(UUID org, UUID project, UUID task, UUID user, int limit, String before) {
        scope(org,project,task,user,false); size(limit); Position position=cursor(before);
        List<Object> args=new ArrayList<>(List.of(org,task));
        String condition=after("c",position,args); args.add(limit+1);
        var rows=jdbc.query("SELECT c.*, u.full_name AS author_name FROM projectflow.task_comments c LEFT JOIN projectflow.app_users u ON u.id=c.author_id WHERE c.organization_id=? AND c.task_id=?"+condition+" ORDER BY c.created_at DESC,c.id DESC LIMIT ?",COMMENTS,args.toArray());
        boolean more=rows.size()>limit; var items=rows.subList(0,Math.min(rows.size(),limit));
        return new Page<>(items,more?encode(items.getLast().createdAt(),items.getLast().id()):null);
    }
    @Transactional(readOnly=true)
    public Page<Activity> activity(UUID org, UUID project, UUID task, UUID user, int limit, String before) {
        scope(org,project,task,user,false); size(limit); Position position=cursor(before);
        List<Object> args=new ArrayList<>(List.of(org,task)); String condition=after("a",position,args); args.add(limit+1);
        var rows=jdbc.query("SELECT a.*,u.full_name AS actor_name FROM projectflow.task_activity a LEFT JOIN projectflow.app_users u ON u.id=a.actor_id WHERE a.organization_id=? AND a.task_id=?"+condition+" ORDER BY a.created_at DESC,a.id DESC LIMIT ?",ACTIVITIES,args.toArray());
        boolean more=rows.size()>limit; var items=rows.subList(0,Math.min(rows.size(),limit));
        return new Page<>(items,more?encode(items.getLast().createdAt(),items.getLast().id()):null);
    }
    private UUID event(UUID org, UUID task, UUID actor, String type, String field, String oldValue, String newValue, UUID comment) {
        return jdbc.queryForObject("INSERT INTO projectflow.task_activity(organization_id,task_id,actor_id,event_type,field_name,before_value,after_value,comment_id) VALUES (?,?,?,?,?,?,?,?) RETURNING id",UUID.class,org,task,actor,type,field,oldValue,newValue,comment);
    }
    private void notify(UUID org, UUID recipient, UUID actor, UUID event, UUID comment, String kind) {
        if (recipient == null || recipient.equals(actor)) return;
        // Membership FK and share lock keep recipient eligibility valid through commit.
        if (projects.membershipRole(org,recipient,true).isEmpty()) return;
        jdbc.update("INSERT INTO projectflow.notifications(organization_id,recipient_id,activity_id,comment_id,kind) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING",org,recipient,event,comment,kind);
    }
    /** Called within TaskService's transaction after its task/membership locks and input checks. */
    @Transactional(propagation=org.springframework.transaction.annotation.Propagation.MANDATORY)
    public void taskChanged(Task before, Task after, UUID actor) {
        UUID org=after.organizationId(), task=after.id();
        if (before == null) {
            UUID event=event(org,task,actor,"TASK_CREATED",null,null,null,null);
            notify(org,after.assigneeId(),actor,event,null,"TASK_ASSIGNED"); return;
        }
        if (!Objects.equals(before.sprintId(),after.sprintId())) event(org,task,actor,"SPRINT_CHANGED","sprintId",before.sprintId()==null?null:before.sprintId().toString(),after.sprintId()==null?null:after.sprintId().toString(),null);
        if (!Objects.equals(before.storyPoints(),after.storyPoints())) event(org,task,actor,"ESTIMATE_CHANGED","storyPoints",before.storyPoints()==null?null:before.storyPoints().toString(),after.storyPoints()==null?null:after.storyPoints().toString(),null);
        if (before.status()!=after.status()) event(org,task,actor,"STATUS_CHANGED","status",before.status().name(),after.status().name(),null);
        if (before.priority()!=after.priority()) event(org,task,actor,"PRIORITY_CHANGED","priority",before.priority().name(),after.priority().name(),null);
        if (!Objects.equals(before.assigneeId(),after.assigneeId())) {
            UUID e=event(org,task,actor,"ASSIGNEE_CHANGED","assigneeId",before.assigneeId()==null?null:before.assigneeId().toString(),after.assigneeId()==null?null:after.assigneeId().toString(),null);
            notify(org,after.assigneeId(),actor,e,null,"TASK_ASSIGNED");
        }
        if (!Objects.equals(before.title(),after.title())) event(org,task,actor,"TASK_EDITED","title",null,null,null);
        if (!Objects.equals(before.description(),after.description())) event(org,task,actor,"TASK_EDITED","description",null,null,null);
        if (!Objects.equals(before.dueDate(),after.dueDate())) event(org,task,actor,"TASK_EDITED","dueDate",null,null,null);
    }
    /** TeamService holds its organization authorization lock; record FK-driven unassignment too. */
    @Transactional(propagation=org.springframework.transaction.annotation.Propagation.MANDATORY)
    public void memberRemoved(UUID organization, UUID target, UUID actor) {
        var assigned=jdbc.query("SELECT id FROM projectflow.tasks WHERE organization_id=? AND assignee_id=? FOR UPDATE",(r,n)->r.getObject(1,UUID.class),organization,target);
        for (UUID task:assigned) event(organization,task,actor,"ASSIGNEE_CHANGED","assigneeId",target.toString(),null,null);
    }
    private Set<UUID> mentions(UUID org, String body) {
        Set<UUID> ids=new TreeSet<>();
        var matcher=Pattern.compile("@\\[([0-9a-fA-F-]{36})\\]").matcher(body);
        while (matcher.find()) {
            try { ids.add(UUID.fromString(matcher.group(1))); } catch (IllegalArgumentException ex) { throw error(HttpStatus.BAD_REQUEST,"INVALID_MENTION"); }
        }
        if (ids.size()>20) throw error(HttpStatus.BAD_REQUEST,"INVALID_MENTION");
        for (UUID id:ids) if (projects.membershipRole(org,id,true).isEmpty()) throw error(HttpStatus.BAD_REQUEST,"INVALID_MENTION");
        return ids;
    }
    private Comment comment(UUID org, UUID task, UUID id) {
        return jdbc.query("SELECT c.*,u.full_name AS author_name FROM projectflow.task_comments c LEFT JOIN projectflow.app_users u ON u.id=c.author_id WHERE c.organization_id=? AND c.task_id=? AND c.id=?",COMMENTS,org,task,id)
                .stream().findFirst().orElseThrow(() -> error(HttpStatus.NOT_FOUND,"COMMENT_NOT_FOUND"));
    }
    private void mentionNotifications(UUID org, UUID id, UUID actor, UUID event, Set<UUID> ids) {
        jdbc.update("DELETE FROM projectflow.comment_mentions WHERE organization_id=? AND comment_id=?",org,id);
        for (UUID recipient:ids) {
            jdbc.update("INSERT INTO projectflow.comment_mentions(organization_id,comment_id,user_id) VALUES (?,?,?)",org,id,recipient);
            notify(org,recipient,actor,event,id,"MENTION");
        }
    }
    @Transactional
    public Comment createComment(UUID org, UUID project, UUID task, UUID actor, String text, UUID request) {
        scope(org,project,task,actor,true); String body=text.strip();
        // The immutable request hash allows safe retries even after later edits/deletion.
        String hash;
        try { hash=HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(body.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException ex) { throw new IllegalStateException("SHA-256 unavailable"); }
        var existing=jdbc.query("SELECT id,request_hash FROM projectflow.task_comments WHERE organization_id=? AND task_id=? AND author_id=? AND request_id=?",(r,n)->Map.entry(r.getObject("id",UUID.class),r.getString("request_hash")),org,task,actor,request);
        if (!existing.isEmpty()) {
            if (!existing.getFirst().getValue().equals(hash)) throw error(HttpStatus.CONFLICT,"IDEMPOTENCY_CONFLICT");
            return comment(org,task,existing.getFirst().getKey());
        }
        Set<UUID> ids=mentions(org,body);
        UUID id=jdbc.queryForObject("INSERT INTO projectflow.task_comments(organization_id,task_id,author_id,body,request_id,request_hash) VALUES (?,?,?,?,?,?) RETURNING id",UUID.class,org,task,actor,body,request,hash);
        UUID e=event(org,task,actor,"COMMENT_CREATED",null,null,null,id);
        mentionNotifications(org,id,actor,e,ids); return comment(org,task,id);
    }
    @Transactional
    public Comment editComment(UUID org, UUID project, UUID task, UUID id, UUID actor, String text, int version) {
        scope(org,project,task,actor,true); Comment old=comment(org,task,id);
        if (!actor.equals(old.authorId())) throw error(HttpStatus.FORBIDDEN,"COMMENT_AUTHOR_REQUIRED");
        if (old.deletedAt()!=null) throw error(HttpStatus.GONE,"COMMENT_DELETED");
        String body=text.strip();
        if (old.version()!=version) throw error(HttpStatus.CONFLICT,"COMMENT_VERSION_CONFLICT");
        if (body.equals(old.body())) return old;
        Set<UUID> ids=mentions(org,body);
        jdbc.update("UPDATE projectflow.task_comments SET body=?,version=version+1,updated_at=clock_timestamp() WHERE id=? AND organization_id=?",body,id,org);
        UUID e=event(org,task,actor,"COMMENT_EDITED",null,null,null,id);
        mentionNotifications(org,id,actor,e,ids); return comment(org,task,id);
    }
    @Transactional
    public void deleteComment(UUID org, UUID project, UUID task, UUID id, UUID actor, int version) {
        scope(org,project,task,actor,true); Comment old=comment(org,task,id);
        if (!actor.equals(old.authorId())) throw error(HttpStatus.FORBIDDEN,"COMMENT_AUTHOR_REQUIRED");
        if (old.deletedAt()!=null) return;
        if (old.version()!=version) throw error(HttpStatus.CONFLICT,"COMMENT_VERSION_CONFLICT");
        jdbc.update("UPDATE projectflow.task_comments SET body=NULL,deleted_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1 WHERE id=? AND organization_id=?",id,org);
        jdbc.update("DELETE FROM projectflow.comment_mentions WHERE organization_id=? AND comment_id=?",org,id);
        jdbc.update("DELETE FROM projectflow.notifications WHERE organization_id=? AND comment_id=?",org,id);
        event(org,task,actor,"COMMENT_DELETED",null,null,null,id);
    }
    @Transactional(readOnly=true)
    public Page<Notification> notifications(UUID org, UUID user, int limit, String before) {
        member(org,user,false); size(limit); Position position=cursor(before);
        List<Object> args=new ArrayList<>(List.of(org,user)); String condition=after("n",position,args); args.add(limit+1);
        var rows=jdbc.query("SELECT n.*,a.task_id,t.project_id FROM projectflow.notifications n LEFT JOIN projectflow.task_activity a ON a.id=n.activity_id AND a.organization_id=n.organization_id LEFT JOIN projectflow.tasks t ON t.id=a.task_id AND t.organization_id=a.organization_id WHERE n.organization_id=? AND n.recipient_id=?"+VISIBLE.replace("notifications.","n.")+condition+" ORDER BY n.created_at DESC,n.id DESC LIMIT ?",NOTIFICATIONS,args.toArray());
        boolean more=rows.size()>limit; var items=rows.subList(0,Math.min(rows.size(),limit));
        return new Page<>(items,more?encode(items.getLast().createdAt(),items.getLast().id()):null);
    }
    private static final String VISIBLE=" AND (conversation_id IS NULL OR EXISTS(SELECT 1 FROM projectflow.chat_participants cp JOIN projectflow.organization_memberships cm ON cm.organization_id=cp.organization_id AND cm.user_id=cp.user_id WHERE cp.organization_id=notifications.organization_id AND cp.conversation_id=notifications.conversation_id AND cp.user_id=notifications.recipient_id))";
    @Transactional(readOnly=true)
    public Unread unread(UUID org, UUID user) {
        member(org,user,false); return new Unread(jdbc.queryForObject("SELECT count(*) FROM projectflow.notifications WHERE organization_id=? AND recipient_id=? AND read_at IS NULL"+VISIBLE,Long.class,org,user));
    }
    @Transactional
    public void read(UUID org, UUID id, UUID user) {
        member(org,user,true);
        if (jdbc.update("UPDATE projectflow.notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE organization_id=? AND id=? AND recipient_id=?"+VISIBLE,org,id,user)==0)
            throw error(HttpStatus.NOT_FOUND,"NOTIFICATION_NOT_FOUND");
    }
    @Transactional public void readAll(UUID org,UUID user) {
        member(org,user,true);
        jdbc.update("UPDATE projectflow.notifications SET read_at=coalesce(read_at,clock_timestamp()) WHERE organization_id=? AND recipient_id=? AND read_at IS NULL"+VISIBLE,org,user);
    }

}
