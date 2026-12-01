package com.projectflow.backend.activity;

import java.util.*;
import java.time.OffsetDateTime;
import java.nio.charset.StandardCharsets;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.pagination.*;
import com.projectflow.backend.project.ProjectRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.util.*;

@Service
public class OrganizationActivityService {
    public static final Set<String> TYPES=Set.of("TASK_CREATED","STATUS_CHANGED","PRIORITY_CHANGED","ASSIGNEE_CHANGED","TASK_EDITED","SPRINT_CHANGED","ESTIMATE_CHANGED","SPRINT_CREATED","SPRINT_UPDATED","SPRINT_STARTED","SPRINT_COMPLETED","PROJECT_CREATED","INVITATION_ACCEPTED");
    public record Event(String id,UUID organizationId,String type,String source,UUID actorId,String actorName,UUID projectId,String projectName,UUID taskId,String taskTitle,UUID sprintId,String sprintName,OffsetDateTime createdAt) {}
    public record Query(CollectionRequest page,String type,UUID project,UUID actor) {
        public static Query parse(MultiValueMap<String,String> raw){
            try{
                if(raw.entrySet().stream().anyMatch(e->!Set.of("limit","cursor","type","projectId","actorId").contains(e.getKey())||e.getValue().size()!=1))throw new IllegalArgumentException();
                var base=new LinkedMultiValueMap<String,String>();for(String key:List.of("limit","cursor"))if(raw.containsKey(key))base.put(key,raw.get(key));
                String type=raw.getFirst("type");if(type!=null&&!TYPES.contains(type))throw new IllegalArgumentException();
                return new Query(CollectionRequest.parse(base,false),type,uuid(raw.getFirst("projectId")),uuid(raw.getFirst("actorId")));
            }catch(IllegalArgumentException e){throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_INPUT","Invalid activity filters.");}
        }
        private static UUID uuid(String value){if(value==null)return null;UUID id=UUID.fromString(value);if(!id.toString().equalsIgnoreCase(value))throw new IllegalArgumentException();return id;}
    }
    private final JdbcTemplate db;private final ProjectRepository projects;
    public OrganizationActivityService(JdbcTemplate db,ProjectRepository projects){this.db=db;this.projects=projects;}
    private CursorScope scope(UUID org,UUID user,Query q,String source,boolean team){return new CursorScope("organization-activity",CursorScope.Order.CREATED_DESC,Map.of("organizationId",org.toString(),"userId",user.toString(),"type",q.type()==null?"all":q.type(),"project",q.project()==null?"all":q.project().toString(),"actor",q.actor()==null?"all":q.actor().toString(),"boundarySource",source,"teamVisible",Boolean.toString(team)));}
    // The outer envelope preserves source as a tie-breaker, even if two tables share a UUID.
    private String cursor(UUID org,UUID user,Query q,Event event,boolean team){String source=event.source();String inner=CursorCodec.encode(scope(org,user,q,source,team),new CursorCodec.TimestampPosition(event.createdAt(),UUID.fromString(event.id().substring(event.id().indexOf(':')+1))));return Base64.getUrlEncoder().withoutPadding().encodeToString((source+":"+inner).getBytes(StandardCharsets.US_ASCII));}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public CollectionPage<Event> list(UUID org,UUID user,Query q){
        String role=projects.membershipRole(org,user,false).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"ORGANIZATION_NOT_FOUND","Workspace unavailable."));
        boolean team=Set.of("OWNER","ADMIN").contains(role);
        if("INVITATION_ACCEPTED".equals(q.type())&&!team)throw new ApiException(HttpStatus.FORBIDDEN,"INVITATION_ACCESS_DENIED","This activity requires workspace management permission.");
        if(q.project()!=null)projects.find(org,q.project()).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND","Project unavailable."));
        String boundary=null;CursorCodec.TimestampPosition at=null;
        if(q.page().cursor()!=null){
            try{String decoded=new String(Base64.getUrlDecoder().decode(q.page().cursor()),StandardCharsets.US_ASCII);int split=decoded.indexOf(':');if(split<0)throw new IllegalArgumentException();boundary=decoded.substring(0,split);if(!Set.of("TASK","SPRINT","PROJECT","TEAM").contains(boundary))throw new IllegalArgumentException();at=(CursorCodec.TimestampPosition)CursorCodec.decode(decoded.substring(split+1),scope(org,user,q,boundary,team));}
            catch(IllegalArgumentException e){throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_CURSOR","Invalid activity cursor.");}
        }
        String union="""
          WITH events AS (
            SELECT a.id,'TASK'::text AS source,a.organization_id,a.event_type AS type,a.actor_id,t.project_id,a.task_id,NULL::uuid AS sprint_id,a.created_at
            FROM projectflow.task_activity a JOIN projectflow.tasks t ON t.organization_id=a.organization_id AND t.id=a.task_id
            WHERE a.organization_id=? AND a.event_type IN ('TASK_CREATED','STATUS_CHANGED','PRIORITY_CHANGED','ASSIGNEE_CHANGED','TASK_EDITED','SPRINT_CHANGED','ESTIMATE_CHANGED')
            UNION ALL
            SELECT h.id,'SPRINT',h.organization_id,'SPRINT_'||h.action,h.actor_id,h.project_id,NULL::uuid,h.sprint_id,h.created_at
            FROM projectflow.sprint_history h WHERE h.organization_id=?
            UNION ALL
            SELECT p.id,'PROJECT',p.organization_id,'PROJECT_CREATED',p.created_by,p.id,NULL::uuid,NULL::uuid,p.created_at
            FROM projectflow.projects p WHERE p.organization_id=?
            UNION ALL
            SELECT i.id,'TEAM',i.organization_id,'INVITATION_ACCEPTED',i.accepted_by,NULL::uuid,NULL::uuid,NULL::uuid,i.accepted_at
            FROM projectflow.organization_invitations i WHERE i.organization_id=? AND i.accepted_at IS NOT NULL AND ?
          )
          """;
        String from=" FROM events e LEFT JOIN projectflow.projects p ON p.organization_id=e.organization_id AND p.id=e.project_id LEFT JOIN projectflow.tasks t ON t.organization_id=e.organization_id AND t.project_id=e.project_id AND t.id=e.task_id LEFT JOIN projectflow.sprints s ON s.organization_id=e.organization_id AND s.project_id=e.project_id AND s.id=e.sprint_id LEFT JOIN projectflow.app_users u ON u.id=e.actor_id";
        String where=" WHERE (e.source='TEAM' OR p.id IS NOT NULL) AND (e.task_id IS NULL OR t.id IS NOT NULL) AND (e.sprint_id IS NULL OR s.id IS NOT NULL)";
        var args=new ArrayList<Object>(List.of(org,org,org,org,team));
        if(q.type()!=null){where+=" AND e.type=?";args.add(q.type());}
        if(q.project()!=null){where+=" AND e.project_id=?";args.add(q.project());}
        if(q.actor()!=null){where+=" AND e.actor_id=?";args.add(q.actor());}
        long count=db.queryForObject(union+"SELECT count(*)"+from+where,Long.class,args.toArray());
        if(at!=null){where+=" AND (e.created_at,e.source,e.id)<(?,?,?)";args.add(at.at());args.add(boundary);args.add(at.id());}
        args.add(q.page().page().fetchLimit());
        var rows=db.query(union+"SELECT e.*,p.name AS project_name,t.title AS task_title,s.name AS sprint_name,u.full_name AS actor_name"+from+where+" ORDER BY e.created_at DESC,e.source DESC,e.id DESC LIMIT ?",(r,n)->new Event(r.getString("source")+":"+r.getObject("id",UUID.class),org,r.getString("type"),r.getString("source"),r.getObject("actor_id",UUID.class),r.getString("actor_name"),r.getObject("project_id",UUID.class),r.getString("project_name"),r.getObject("task_id",UUID.class),r.getString("task_title"),r.getObject("sprint_id",UUID.class),r.getString("sprint_name"),r.getObject("created_at",OffsetDateTime.class)),args.toArray());
        return new CollectionPage<>(Page.fromFetched(rows,q.page().page(),event->cursor(org,user,q,event,team)),count);
    }
}
