CREATE TABLE projectflow.sprints (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    project_id UUID NOT NULL,
    name VARCHAR(150) NOT NULL CHECK (name ~ '[^[:space:]]'),
    goal VARCHAR(2000),
    start_date DATE NOT NULL CHECK (start_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    end_date DATE NOT NULL CHECK (end_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31' AND end_date >= start_date),
    status VARCHAR(10) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','ACTIVE','COMPLETED')),
    created_by UUID REFERENCES projectflow.app_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    snapshot_total_tasks BIGINT,
    snapshot_completed_tasks BIGINT,
    snapshot_total_points BIGINT,
    snapshot_completed_points BIGINT,
    UNIQUE (id, project_id, organization_id),
    FOREIGN KEY (project_id,organization_id) REFERENCES projectflow.projects(id,organization_id) ON DELETE CASCADE,
    CHECK ((status='PLANNED' AND started_at IS NULL AND completed_at IS NULL) OR (status='ACTIVE' AND started_at IS NOT NULL AND completed_at IS NULL) OR (status='COMPLETED' AND started_at IS NOT NULL AND completed_at IS NOT NULL)),
    CHECK ((status <> 'COMPLETED' AND snapshot_total_tasks IS NULL AND snapshot_completed_tasks IS NULL AND snapshot_total_points IS NULL AND snapshot_completed_points IS NULL) OR
           (status = 'COMPLETED' AND snapshot_total_tasks IS NOT NULL AND snapshot_completed_tasks IS NOT NULL AND snapshot_total_points IS NOT NULL AND snapshot_completed_points IS NOT NULL
             AND snapshot_total_tasks >= 0 AND snapshot_completed_tasks BETWEEN 0 AND snapshot_total_tasks AND snapshot_total_points >= 0 AND snapshot_completed_points BETWEEN 0 AND snapshot_total_points))
);
CREATE UNIQUE INDEX uq_sprints_one_active ON projectflow.sprints(project_id) WHERE status='ACTIVE';
CREATE INDEX idx_sprints_project_created ON projectflow.sprints(organization_id,project_id,created_at,id);
CREATE INDEX idx_sprints_creator ON projectflow.sprints(created_by);
ALTER TABLE projectflow.tasks ADD COLUMN sprint_id UUID;
ALTER TABLE projectflow.tasks ADD COLUMN story_points SMALLINT CHECK (story_points IN (1,2,3,5,8,13,21));
ALTER TABLE projectflow.tasks ADD CONSTRAINT fk_tasks_sprint_scope FOREIGN KEY (sprint_id,project_id,organization_id)
    REFERENCES projectflow.sprints(id,project_id,organization_id) ON DELETE NO ACTION;
CREATE INDEX idx_tasks_sprint ON projectflow.tasks(organization_id,project_id,sprint_id,created_at,id);
CREATE TABLE projectflow.sprint_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    project_id UUID NOT NULL,
    sprint_id UUID NOT NULL,
    actor_id UUID REFERENCES projectflow.app_users(id) ON DELETE SET NULL,
    action VARCHAR(10) NOT NULL CHECK (action IN ('CREATED','UPDATED','STARTED','COMPLETED')),
    unfinished_action VARCHAR(10) CHECK (unfinished_action IN ('NONE','BACKLOG','SPRINT')),
    destination_sprint_id UUID,
    moved_tasks BIGINT NOT NULL DEFAULT 0 CHECK (moved_tasks >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (sprint_id,project_id,organization_id) REFERENCES projectflow.sprints(id,project_id,organization_id) ON DELETE CASCADE,
    FOREIGN KEY (destination_sprint_id,project_id,organization_id) REFERENCES projectflow.sprints(id,project_id,organization_id) ON DELETE NO ACTION,
    CHECK ((action='COMPLETED' AND unfinished_action IS NOT NULL) OR (action<>'COMPLETED' AND unfinished_action IS NULL AND destination_sprint_id IS NULL AND moved_tasks=0)),
    CHECK (unfinished_action IS DISTINCT FROM 'NONE' OR moved_tasks=0),
    CHECK ((unfinished_action='SPRINT' AND destination_sprint_id IS NOT NULL) OR (unfinished_action IS DISTINCT FROM 'SPRINT' AND destination_sprint_id IS NULL))
);
CREATE INDEX idx_sprint_history_page ON projectflow.sprint_history(organization_id,project_id,sprint_id,created_at,id);
CREATE INDEX idx_sprint_history_actor ON projectflow.sprint_history(actor_id);
CREATE INDEX idx_sprint_history_destination ON projectflow.sprint_history(destination_sprint_id,project_id,organization_id);
-- Extend task-change audit vocabulary; lifecycle events stay in sprint_history.
ALTER TABLE projectflow.task_activity DROP CONSTRAINT task_activity_event_type_check;
ALTER TABLE projectflow.task_activity ADD CONSTRAINT task_activity_event_type_check CHECK (event_type IN ('TASK_CREATED','STATUS_CHANGED','PRIORITY_CHANGED','ASSIGNEE_CHANGED','TASK_EDITED','COMMENT_CREATED','COMMENT_EDITED','COMMENT_DELETED','SPRINT_CHANGED','ESTIMATE_CHANGED'));
ALTER TABLE projectflow.task_activity DROP CONSTRAINT task_activity_field_name_check;
ALTER TABLE projectflow.task_activity ADD CONSTRAINT task_activity_field_name_check CHECK (field_name IN ('status','priority','assigneeId','title','description','dueDate','sprintId','storyPoints'));
-- Planning IDs and numeric estimates are safe audit values; text bodies remain excluded.
ALTER TABLE projectflow.task_activity DROP CONSTRAINT task_activity_check;
ALTER TABLE projectflow.task_activity ADD CONSTRAINT task_activity_check CHECK (field_name IN ('status','priority','assigneeId','sprintId','storyPoints') OR (before_value IS NULL AND after_value IS NULL));
