package com.projectflow.backend.task;

import java.util.*;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.pagination.*;
import com.projectflow.backend.project.ProjectRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.util.*;

@Service
public class MyTasksService {
    public record Item(Task task,String projectName,String assigneeName,String sprintName) {}
    public record Query(CollectionRequest collection,TaskStatus status,TaskPriority priority,UUID project,String sprint,CursorScope.Order sort) {
        public static Query parse(MultiValueMap<String,String> values) {
            try {
                if(values.entrySet().stream().anyMatch(e->!Set.of("limit","cursor","q","status","priority","projectId","sprint","sort").contains(e.getKey())||e.getValue().size()!=1))throw new IllegalArgumentException();
                var base=new LinkedMultiValueMap<String,String>();
                for(String key:List.of("limit","cursor","q"))if(values.containsKey(key))base.put(key,values.get(key));
                String sprint=values.getFirst("sprint");if(sprint==null)sprint="all";
                if(!Set.of("all","none").contains(sprint))sprint=uuid(sprint).toString();
                String order=values.getFirst("sort");
                return new Query(CollectionRequest.parse(base,true),values.getFirst("status")==null?null:TaskStatus.valueOf(values.getFirst("status")),
                    values.getFirst("priority")==null?null:TaskPriority.valueOf(values.getFirst("priority")),
                    values.getFirst("projectId")==null?null:uuid(values.getFirst("projectId")),sprint,
                    order==null?CursorScope.Order.CREATED_DESC:CursorScope.Order.valueOf(order));
            }catch(IllegalArgumentException e){throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_INPUT","Invalid My Tasks query.");}
        }
        private static UUID uuid(String value){UUID id=UUID.fromString(value);if(!id.toString().equalsIgnoreCase(value))throw new IllegalArgumentException();return id;}
    }
    private final JdbcTemplate db;private final ProjectRepository projects;
    public MyTasksService(JdbcTemplate db,ProjectRepository projects){this.db=db;this.projects=projects;}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public CollectionPage<Item> list(UUID org,UUID user,Query q){
        projects.membershipRole(org,user,false).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"ORGANIZATION_NOT_FOUND","Workspace unavailable."));
        if(q.project()!=null)projects.find(org,q.project()).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND","Project unavailable."));
        if(!Set.of("all","none").contains(q.sprint())&&!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM projectflow.sprints WHERE organization_id=? AND id=? AND (?::uuid IS NULL OR project_id=?))",Boolean.class,org,UUID.fromString(q.sprint()),q.project(),q.project())))
            throw new ApiException(HttpStatus.NOT_FOUND,"SPRINT_NOT_FOUND","Sprint unavailable.");
        var scope=new CursorScope("my-tasks",q.sort(),Map.of("organizationId",org.toString(),"userId",user.toString(),"q",q.collection().query(),"status",q.status()==null?"all":q.status().name(),"priority",q.priority()==null?"all":q.priority().name(),"project",q.project()==null?"all":q.project().toString(),"sprint",q.sprint()));
        var position=CursorCodec.decode(q.collection().cursor(),scope);
        var args=new ArrayList<Object>(List.of(org,user,q.collection().query()));
        String where=" WHERE t.organization_id=? AND t.assignee_id=? AND position(? in lower(regexp_replace(t.title,'[[:space:]]+',' ','g')))>0";
        if(q.status()!=null){where+=" AND t.status=?";args.add(q.status().name());}
        if(q.priority()!=null){where+=" AND t.priority=?";args.add(q.priority().name());}
        if(q.project()!=null){where+=" AND t.project_id=?";args.add(q.project());}
        if(q.sprint().equals("none"))where+=" AND t.sprint_id IS NULL";
        else if(!q.sprint().equals("all")){where+=" AND t.sprint_id=?";args.add(UUID.fromString(q.sprint()));}
        String from=" FROM projectflow.tasks t JOIN projectflow.projects p ON p.organization_id=t.organization_id AND p.id=t.project_id JOIN projectflow.app_users u ON u.id=t.assignee_id LEFT JOIN projectflow.sprints s ON s.organization_id=t.organization_id AND s.project_id=t.project_id AND s.id=t.sprint_id";
        long total=db.queryForObject("SELECT count(*)"+from+where,Long.class,args.toArray());
        boolean names=q.sort()==CursorScope.Order.NAME_ASC,descending=q.sort()==CursorScope.Order.CREATED_DESC;
        if(position instanceof CursorCodec.NamePosition at){where+=" AND (t.title,t.id)>(?,?)";args.add(at.name());args.add(at.id());}
        if(position instanceof CursorCodec.TimestampPosition at){where+=" AND (t.created_at,t.id)"+(descending?"<":">")+"(?,?)";args.add(at.at());args.add(at.id());}
        args.add(q.collection().page().fetchLimit());
        String order=names?"t.title,t.id":descending?"t.created_at DESC,t.id DESC":"t.created_at,t.id";
        var rows=db.query("SELECT t.*,p.name AS project_name,u.full_name AS assignee_name,s.name AS sprint_name"+from+where+" ORDER BY "+order+" LIMIT ?",(r,n)->new Item(TaskRepository.MAPPER.mapRow(r,n),r.getString("project_name"),r.getString("assignee_name"),r.getString("sprint_name")),args.toArray());
        var page=Page.fromFetched(rows,q.collection().page(),item->CursorCodec.encode(scope,names?new CursorCodec.NamePosition(item.task().title(),item.task().id()):new CursorCodec.TimestampPosition(item.task().createdAt(),item.task().id())));
        return new CollectionPage<>(page,total);
    }
}
