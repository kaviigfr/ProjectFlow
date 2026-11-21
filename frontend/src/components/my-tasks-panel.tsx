"use client";
import {useEffect,useId,useRef,useState} from 'react';
import type {Organization} from '@/lib/dashboard-data';
import {parseMyTasks,type MyTask} from '@/lib/my-tasks';
import {parseCollection} from '@/lib/collection-pagination';
import {parseProject} from '@/lib/projects';
import {TASK_STATUSES,TASK_PRIORITIES,TASK_STATUS_LABELS,canMoveTask,parseTask,taskError} from '@/lib/tasks';
import {useCollectionPages} from './use-collection-pages';
import {CollectionControls} from './collection-controls';
import {TaskDialog} from './task-dialog';

export function MyTasksPanel(props:{organization:Organization;userId:string|null;refreshVersion?:number}){return <MyTasksWorkspace key={props.organization.id+':'+props.userId} {...props}/>;}
function MyTasksWorkspace({organization,userId,refreshVersion=0}:{organization:Organization;userId:string|null;refreshVersion?:number}){
 const id=useId(),[search,setSearch]=useState(''),[q,setQ]=useState(''),[status,setStatus]=useState(''),[priority,setPriority]=useState(''),[project,setProject]=useState(''),[sprint,setSprint]=useState('all'),[sort,setSort]=useState('CREATED_DESC'),[group,setGroup]=useState('project'),[revision,bump]=useState(0),[selected,setSelected]=useState<MyTask|null>(null),[pending,setPending]=useState<string|null>(null),[error,setError]=useState<number|null>(null);
 const alive=useRef(false),busy=useRef(false),operation=useRef<AbortController|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.abort();};},[]);
 useEffect(()=>{const timer=setTimeout(()=>setQ(search.trim().replace(/\s+/g,' ').toLowerCase()),250);return()=>clearTimeout(timer);},[search]);
 const query=new URLSearchParams({limit:'20',sort,sprint});if(q)query.set('q',q);if(status)query.set('status',status);if(priority)query.set('priority',priority);if(project)query.set('projectId',project);
 const base=`/api/organizations/${organization.id}`;
 const page=useCollectionPages(`${base}/tasks/mine?${query}`,v=>userId?parseMyTasks(v,organization.id,userId,query):null,`${refreshVersion}:${revision}`,!!userId);
 const projects=useCollectionPages(`${base}/projects`,v=>parseCollection(v,p=>parseProject(p,organization.id)));
 const groups=new Map<string,MyTask[]>();for(const item of page.data?.items??[]){const key=group==='status'?item.task.status:group==='project'?item.task.projectId:group==='sprint'?item.task.sprintId||'none':'all';groups.set(key,[...(groups.get(key)||[]),item]);}
 async function change(item:MyTask,next:string){if(busy.current||!canMoveTask(item.task,organization.membershipRole,userId))return;busy.current=true;setPending(item.id);setError(null);const c=new AbortController();operation.current=c;
  try{const r=await fetch(`${base}/projects/${item.task.projectId}/tasks/${item.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:next}),cache:'no-store',signal:AbortSignal.any([c.signal,AbortSignal.timeout(15000)])});if(!r.ok)throw r.status;if(!parseTask(await r.json(),organization.id,item.task.projectId,item.id))throw 502;if(alive.current)bump(n=>n+1);}catch(e){if(alive.current&&!c.signal.aborted)setError(typeof e==='number'?e:502);}finally{busy.current=false;if(alive.current)setPending(null);}
 }
 return <section className="my-tasks-workspace" aria-label={`My Tasks in ${organization.name}`}><div className="my-tasks-toolbar">
 <label htmlFor={id}>Search<input id={id} type="search" maxLength={100} value={search} placeholder="Search task titles" onChange={e=>setSearch(e.target.value)}/></label>
 <label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{TASK_STATUSES.map(s=><option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>)}</select></label>
 <label>Priority<select value={priority} onChange={e=>setPriority(e.target.value)}><option value="">All priorities</option>{TASK_PRIORITIES.map(p=><option key={p}>{p}</option>)}</select></label>
 <label>Project<select value={project} onChange={e=>setProject(e.target.value)}><option value="">All projects</option>{projects.data?.items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
 <label>Sprint<select value={sprint} onChange={e=>setSprint(e.target.value)}><option value="all">Any sprint</option><option value="none">No sprint</option></select></label>
 <label>Sort<select value={sort} onChange={e=>setSort(e.target.value)}><option value="CREATED_DESC">Newest first</option><option value="CREATED_ASC">Oldest first</option><option value="NAME_ASC">Title A–Z</option></select></label>
 <label>Group<select value={group} onChange={e=>setGroup(e.target.value)}><option value="project">Project</option><option value="status">Status</option><option value="sprint">Sprint</option><option value="none">None</option></select></label>
 <button className="dashboard-button subtle" onClick={()=>{setError(null);bump(n=>n+1);}}>Refresh tasks</button></div>
 {projects.data?.nextCursor&&<button className="quiet-link" disabled={projects.more} onClick={()=>void projects.loadMore()}>Load more project filters</button>}{projects.error&&<p role="status">Project filters could not load. The all-project task view remains available.</p>}
 {!userId?<p role="alert">Sign in again to load your tasks.</p>:<><p className="my-tasks-summary" role="status">{page.data?`${page.data.totalCount} assigned tasks match · ${page.data.items.length} loaded`:'Loading your assigned tasks…'}</p>{error&&<p className="project-error" role="alert">{taskError(error)} Refresh to check the saved state.</p>}
 {page.data&&!page.data.items.length&&<div className="workspace-empty"><h2>No matching tasks</h2><p>Tasks assigned to you in this workspace appear here. Try clearing the filters.</p></div>}
 <div className="my-tasks-results">{[...groups].map(([name,items])=><section className="my-tasks-group" key={name}><h2>{group==='project'?items[0].projectName:group==='sprint'?items[0].sprintName||'No sprint':group==='status'?TASK_STATUS_LABELS[items[0].task.status]:'All tasks'}<span>{items.length} loaded</span></h2><ul>{items.map(item=><li className="my-task-row" key={item.id}><button className="my-task-title" disabled={pending!==null} onClick={()=>setSelected(item)}><strong>{item.task.title}</strong><span>{item.projectName}{item.sprintName?` · ${item.sprintName}`:' · No sprint'}</span></button><span className={'project-status priority-'+item.task.priority.toLowerCase()}>{item.task.priority}</span><span className="my-task-assignee">{item.assigneeName}</span><label className="my-task-status"><span className="sr-only">Status for {item.task.title}</span><select value={item.task.status} disabled={pending!==null||!canMoveTask(item.task,organization.membershipRole,userId)} onChange={e=>void change(item,e.target.value)}>{TASK_STATUSES.map(s=><option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>)}</select></label></li>)}</ul></section>)}</div><CollectionControls page={page} label="tasks"/></>}
 {selected&&<TaskDialog organizationId={organization.id} projectId={selected.task.projectId} taskId={selected.id} role={organization.membershipRole} userId={userId} members={null} onClose={()=>setSelected(null)} onSaved={()=>{setSelected(null);bump(n=>n+1);}} onForbidden={()=>{setError(403);bump(n=>n+1);}}/>}
 </section>;
}
