package com.projectflow.backend.sprint;

import com.projectflow.backend.pagination.*;
import org.springframework.transaction.annotation.Isolation;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import com.projectflow.backend.pagination.*;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.http.HttpStatus;
import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.project.ProjectRepository;
import com.projectflow.backend.task.*;
import com.projectflow.backend.collaboration.CollaborationService;

@Service
public class SprintService {
    public record Progress(long totalTasks,long completedTasks,long remainingTasks,long totalStoryPoints,long completedStoryPoints,long remainingStoryPoints,double completionPercentage) {}
    public record Sprint(UUID id,UUID organizationId,UUID projectId,String name,String goal,LocalDate startDate,LocalDate endDate,String status,
                         UUID createdBy,OffsetDateTime createdAt,OffsetDateTime updatedAt,OffsetDateTime startedAt,OffsetDateTime completedAt,Progress progress) { @Override public String toString(){return "Sprint[id="+id+", status="+status+"]";} }
    public record History(UUID id,UUID sprintId,UUID actorId,String action,String unfinishedAction,UUID destinationSprintId,long movedTasks,OffsetDateTime createdAt) {}
    private final JdbcTemplate jdbc;
    private final ProjectRepository projects;
    private final TaskRepository tasks;
    private final CollaborationService collaboration;
    public SprintService(JdbcTemplate jdbc,ProjectRepository projects,TaskRepository tasks,CollaborationService collaboration) { this.jdbc=jdbc;this.projects=projects;this.tasks=tasks;this.collaboration=collaboration; }
    private ApiException error(HttpStatus status,String code) { return new ApiException(status,code,"Sprint planning request could not be completed."); }
    private void scope(UUID org,UUID project,UUID user,boolean write) {
        String role=projects.membershipRole(org,user,write).orElseThrow(()->error(HttpStatus.NOT_FOUND,"ORGANIZATION_NOT_FOUND"));
        if (write) {
            if (jdbc.query("SELECT id FROM projectflow.projects WHERE organization_id=? AND id=? FOR NO KEY UPDATE",(r,n)->r.getObject(1),org,project).isEmpty()) throw error(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND");
            if (!Set.of("OWNER","ADMIN").contains(role)) throw error(HttpStatus.FORBIDDEN,"SPRINT_WRITE_FORBIDDEN");
        } else projects.find(org,project).orElseThrow(()->error(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND"));
    }
    private static final String SELECT="""
        SELECT s.*,
          CASE WHEN s.status='COMPLETED' THEN s.snapshot_total_tasks ELSE count(t.id) END AS total_tasks,
          CASE WHEN s.status='COMPLETED' THEN s.snapshot_completed_tasks ELSE count(t.id) FILTER (WHERE t.status='DONE') END AS done_tasks,
          CASE WHEN s.status='COMPLETED' THEN s.snapshot_total_points ELSE COALESCE(sum(t.story_points),0) END AS total_points,
          CASE WHEN s.status='COMPLETED' THEN s.snapshot_completed_points ELSE COALESCE(sum(t.story_points) FILTER (WHERE t.status='DONE'),0) END AS done_points
        FROM projectflow.sprints s LEFT JOIN projectflow.tasks t ON t.sprint_id=s.id AND t.project_id=s.project_id AND t.organization_id=s.organization_id
        WHERE s.organization_id=? AND s.project_id=?
        """;
    private static final RowMapper<Sprint> MAPPER=(r,n)->{
        long total=r.getLong("total_tasks"),done=r.getLong("done_tasks"),points=r.getLong("total_points"),donePoints=r.getLong("done_points");
        return new Sprint(r.getObject("id",UUID.class),r.getObject("organization_id",UUID.class),r.getObject("project_id",UUID.class),r.getString("name"),r.getString("goal"),r.getObject("start_date",LocalDate.class),r.getObject("end_date",LocalDate.class),r.getString("status"),r.getObject("created_by",UUID.class),r.getObject("created_at",OffsetDateTime.class),r.getObject("updated_at",OffsetDateTime.class),r.getObject("started_at",OffsetDateTime.class),r.getObject("completed_at",OffsetDateTime.class),new Progress(total,done,total-done,points,donePoints,points-donePoints,total==0?0:Math.round(done*10000.0/total)/100.0));
    };
    private Sprint find(UUID org,UUID project,UUID id) {
        return jdbc.query(SELECT+" AND s.id=? GROUP BY s.id",MAPPER,org,project,id).stream().findFirst().orElseThrow(()->error(HttpStatus.NOT_FOUND,"SPRINT_NOT_FOUND"));
    }
    private void history(UUID org,UUID project,UUID sprint,UUID actor,String action,String decision,UUID destination,long moved) {
        jdbc.update("INSERT INTO projectflow.sprint_history(organization_id,project_id,sprint_id,actor_id,action,unfinished_action,destination_sprint_id,moved_tasks) VALUES (?,?,?,?,?,?,?,?)",org,project,sprint,actor,action,decision,destination,moved);
    }
    private void dates(String name,String goal,LocalDate start,LocalDate end) {
        if (name==null || name.isBlank() || name.length()>150 || (goal!=null && goal.length()>2000) || start==null || end==null || start.getYear()<1 || start.getYear()>9999 || end.getYear()<1 || end.getYear()>9999 || end.isBefore(start)) throw error(HttpStatus.BAD_REQUEST,"INVALID_INPUT");
    }
    public record Listing(UUID organizationId,UUID projectId,List<String> statuses,List<Sprint> items,String nextCursor,UUID activeSprintId) {}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Listing list(UUID org,UUID project,UUID user,SprintListRequest input) {
        scope(org,project,user,false);
        var cursorScope=new CursorScope("sprints",CursorScope.Order.CREATED_ASC,Map.of(
                "organizationId",org.toString(),"projectId",project.toString(),"statuses",String.join(",",input.statuses())));
        var position=(CursorCodec.TimestampPosition)CursorCodec.decode(input.cursor(),cursorScope);
        var args=new ArrayList<Object>(List.of(org,project));
        String placeholders=String.join(",",Collections.nCopies(input.statuses().size(),"?"));
        args.addAll(input.statuses());
        String where=" WHERE s.organization_id=? AND s.project_id=? AND s.status IN ("+placeholders+")";
        if(position!=null) { where+=" AND (s.created_at,s.id) > (?,?)";args.add(position.at());args.add(position.id()); }
        args.add(input.page().fetchLimit());
        // Metadata only: no task join for the lookahead or off-page sprints.
        var metadata=jdbc.query("""
            SELECT s.*,COALESCE(s.snapshot_total_tasks,0) AS total_tasks,
              COALESCE(s.snapshot_completed_tasks,0) AS done_tasks,
              COALESCE(s.snapshot_total_points,0) AS total_points,
              COALESCE(s.snapshot_completed_points,0) AS done_points FROM projectflow.sprints s
            """+where+" ORDER BY s.created_at,s.id LIMIT ?",MAPPER,args.toArray());
        var page=Page.fromFetched(metadata,input.page(),row->CursorCodec.encode(cursorScope,new CursorCodec.TimestampPosition(row.createdAt(),row.id())));
        var liveIds=page.items().stream().filter(row->!row.status().equals("COMPLETED")).map(Sprint::id).toList();
        var progress=new HashMap<UUID,Progress>();
        if(!liveIds.isEmpty()) {
            var taskArgs=new ArrayList<Object>(List.of(org,project));taskArgs.addAll(liveIds);
            String ids=String.join(",",Collections.nCopies(liveIds.size(),"?"));
            jdbc.query("""
                SELECT sprint_id,count(*) AS total,count(*) FILTER (WHERE status='DONE') AS done,
                  COALESCE(sum(story_points),0) AS points,COALESCE(sum(story_points) FILTER (WHERE status='DONE'),0) AS done_points
                FROM projectflow.tasks WHERE organization_id=? AND project_id=? AND sprint_id IN (
                """+ids+") GROUP BY sprint_id",r->{
                    long total=r.getLong("total"),done=r.getLong("done"),points=r.getLong("points"),donePoints=r.getLong("done_points");
                    progress.put(r.getObject("sprint_id",UUID.class),new Progress(total,done,total-done,points,donePoints,points-donePoints,total==0?0:Math.round(done*10000.0/total)/100.0));
                },taskArgs.toArray());
        }
        var empty=new Progress(0,0,0,0,0,0,0);
        var items=page.items().stream().map(row->withProgress(row,row.status().equals("COMPLETED")?row.progress():progress.getOrDefault(row.id(),empty))).toList();
        return new Listing(org,project,input.statuses(),items,page.nextCursor(),tasks.activeSprint(org,project).orElse(null));
    }
    private Sprint withProgress(Sprint row,Progress progress) {
        return new Sprint(row.id(),row.organizationId(),row.projectId(),row.name(),row.goal(),row.startDate(),row.endDate(),row.status(),row.createdBy(),row.createdAt(),row.updatedAt(),row.startedAt(),row.completedAt(),progress);
    }
    @Transactional(readOnly=true) public Sprint get(UUID org,UUID project,UUID id,UUID user) { scope(org,project,user,false);return find(org,project,id); }
    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public CollectionPage<History> history(UUID org,UUID project,UUID id,UUID user,CollectionRequest request) {
        scope(org,project,user,false);
        // Parent existence only: history authorization must not aggregate current sprint tasks.
        if(jdbc.query("SELECT 1 FROM projectflow.sprints WHERE organization_id=? AND project_id=? AND id=?",(r,n)->1,org,project,id).isEmpty()) throw error(HttpStatus.NOT_FOUND,"SPRINT_NOT_FOUND");
        var scope=new CursorScope("sprint-history",CursorScope.Order.CREATED_ASC,Map.of("organization",org.toString(),"project",project.toString(),"sprint",id.toString()));
        var at=(CursorCodec.TimestampPosition)CursorCodec.decode(request.cursor(),scope);
        var args=new ArrayList<Object>(List.of(org,project,id));String boundary="";
        if(at!=null){boundary=" AND (created_at,id)>(?,?)";args.add(at.at());args.add(at.id());}
        args.add(request.page().fetchLimit());
        var rows=jdbc.query("SELECT * FROM projectflow.sprint_history WHERE organization_id=? AND project_id=? AND sprint_id=?"+boundary+" ORDER BY created_at,id LIMIT ?",(r,n)->new History(r.getObject("id",UUID.class),r.getObject("sprint_id",UUID.class),r.getObject("actor_id",UUID.class),r.getString("action"),r.getString("unfinished_action"),r.getObject("destination_sprint_id",UUID.class),r.getLong("moved_tasks"),r.getObject("created_at",OffsetDateTime.class)),args.toArray());
        return new CollectionPage<>(Page.fromFetched(rows,request.page(),v->CursorCodec.encode(scope,new CursorCodec.TimestampPosition(v.createdAt(),v.id()))),jdbc.queryForObject("SELECT count(*) FROM projectflow.sprint_history WHERE organization_id=? AND project_id=? AND sprint_id=?",Long.class,org,project,id));
    }
    @Transactional public Sprint create(UUID org,UUID project,UUID user,String name,String goal,LocalDate start,LocalDate end) {
        scope(org,project,user,true);dates(name,goal,start,end);
        UUID id=jdbc.queryForObject("INSERT INTO projectflow.sprints(organization_id,project_id,name,goal,start_date,end_date,created_by) VALUES (?,?,?,?,?,?,?) RETURNING id",UUID.class,org,project,name.strip(),goal,start,end,user);
        history(org,project,id,user,"CREATED",null,null,0);return find(org,project,id);
    }
    @Transactional public Sprint edit(UUID org,UUID project,UUID id,UUID user,SprintController.Edit input) {
        scope(org,project,user,true);Sprint old=find(org,project,id);
        if (!old.status().equals("PLANNED")) throw error(HttpStatus.CONFLICT,"SPRINT_NOT_PLANNED");
        var fields=input.fields();String name=fields.containsKey("name")?(String)fields.get("name"):old.name(),goal=fields.containsKey("goal")?(String)fields.get("goal"):old.goal();
        LocalDate start=fields.containsKey("startDate")?LocalDate.parse((String)fields.get("startDate")):old.startDate(),end=fields.containsKey("endDate")?LocalDate.parse((String)fields.get("endDate")):old.endDate();
        dates(name,goal,start,end);
        if (old.name().equals(name.strip()) && Objects.equals(old.goal(),goal) && old.startDate().equals(start) && old.endDate().equals(end)) return old;
        jdbc.update("UPDATE projectflow.sprints SET name=?,goal=?,start_date=?,end_date=?,updated_at=clock_timestamp() WHERE organization_id=? AND project_id=? AND id=?",name.strip(),goal,start,end,org,project,id);
        history(org,project,id,user,"UPDATED",null,null,0);return find(org,project,id);
    }
    @Transactional public Sprint start(UUID org,UUID project,UUID id,UUID user) {
        scope(org,project,user,true);Sprint sprint=find(org,project,id);
        if (!sprint.status().equals("PLANNED")) throw error(HttpStatus.CONFLICT,"SPRINT_NOT_PLANNED");
        if (!jdbc.query("SELECT 1 FROM projectflow.sprints WHERE organization_id=? AND project_id=? AND status='ACTIVE'",(r,n)->1,org,project).isEmpty()) throw error(HttpStatus.CONFLICT,"ACTIVE_SPRINT_EXISTS");
        jdbc.update("UPDATE projectflow.sprints SET status='ACTIVE',started_at=clock_timestamp(),updated_at=clock_timestamp() WHERE organization_id=? AND project_id=? AND id=?",org,project,id);
        history(org,project,id,user,"STARTED",null,null,0);return find(org,project,id);
    }
    @Transactional public Task plan(UUID org,UUID project,UUID task,UUID user,SprintController.Planning input) {
        scope(org,project,user,true);
        Task old=tasks.find(org,project,task,true).orElseThrow(()->error(HttpStatus.NOT_FOUND,"TASK_NOT_FOUND"));
        if (old.sprintId()!=null && find(org,project,old.sprintId()).status().equals("COMPLETED")) throw error(HttpStatus.CONFLICT,"SPRINT_COMPLETED");
        UUID destination=input.fields().containsKey("sprintId")?(input.fields().get("sprintId")==null?null:UUID.fromString((String)input.fields().get("sprintId"))):old.sprintId();
        Integer points=input.fields().containsKey("storyPoints")?(Integer)input.fields().get("storyPoints"):old.storyPoints();
        if (destination!=null && find(org,project,destination).status().equals("COMPLETED")) throw error(HttpStatus.CONFLICT,"SPRINT_COMPLETED");
        if (Objects.equals(old.sprintId(),destination) && Objects.equals(old.storyPoints(),points)) return old;
        jdbc.update("UPDATE projectflow.tasks SET sprint_id=?,story_points=?,updated_at=clock_timestamp() WHERE organization_id=? AND project_id=? AND id=?",destination,points,org,project,task);
        Task updated=tasks.find(org,project,task,false).orElseThrow();collaboration.taskChanged(old,updated,user);return updated;
    }
    @Transactional public Sprint complete(UUID org,UUID project,UUID id,UUID user,String choice,UUID destination) {
        scope(org,project,user,true);Sprint sprint=find(org,project,id);
        if (!sprint.status().equals("ACTIVE")) throw error(HttpStatus.CONFLICT,"SPRINT_NOT_ACTIVE");
        // Planning writes share the project lock; status/field/comment writes share these task locks.
        var ids=jdbc.query("SELECT id FROM projectflow.tasks WHERE organization_id=? AND project_id=? AND sprint_id=? ORDER BY id FOR UPDATE",(r,n)->r.getObject(1,UUID.class),org,project,id);
        Progress snapshot=find(org,project,id).progress();
        if (choice==null) {
            if (snapshot.remainingTasks()>0) throw error(HttpStatus.BAD_REQUEST,"UNFINISHED_CHOICE_REQUIRED");
            choice="NONE";
        }
        if (!Set.of("NONE","BACKLOG","SPRINT").contains(choice) || (choice.equals("NONE") && snapshot.remainingTasks()>0) || (choice.equals("SPRINT") != (destination!=null))) throw error(HttpStatus.BAD_REQUEST,"INVALID_COMPLETION_CHOICE");
        if (destination!=null) {
            if (id.equals(destination) || !find(org,project,destination).status().equals("PLANNED")) throw error(HttpStatus.CONFLICT,"DESTINATION_NOT_PLANNED");
        }
        for (UUID task:ids) {
            Task old=tasks.find(org,project,task,false).orElseThrow();
            if (old.status()==TaskStatus.DONE) continue;
            jdbc.update("UPDATE projectflow.tasks SET sprint_id=?,updated_at=clock_timestamp() WHERE organization_id=? AND project_id=? AND id=?",destination,org,project,task);
            collaboration.taskChanged(old,tasks.find(org,project,task,false).orElseThrow(),user);
        }
        jdbc.update("UPDATE projectflow.sprints SET status='COMPLETED',completed_at=clock_timestamp(),updated_at=clock_timestamp(),snapshot_total_tasks=?,snapshot_completed_tasks=?,snapshot_total_points=?,snapshot_completed_points=? WHERE organization_id=? AND project_id=? AND id=?",snapshot.totalTasks(),snapshot.completedTasks(),snapshot.totalStoryPoints(),snapshot.completedStoryPoints(),org,project,id);
        history(org,project,id,user,"COMPLETED",choice,destination,snapshot.remainingTasks());return find(org,project,id);
    }
}
