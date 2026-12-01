"use client";
import {useEffect,useState} from 'react';
import type {Organization} from '@/lib/dashboard-data';
import {ACTIVITY_LABELS,activityLink,relativeActivityTime,parseOrganizationActivity} from '@/lib/organization-activity';
import {parseCollection,parseMemberPage} from '@/lib/collection-pagination';
import {parseProject} from '@/lib/projects';
import {useCollectionPages} from './use-collection-pages';
import {CollectionControls} from './collection-controls';

export function OrganizationActivityFeed({organization,revision}:{organization:Organization;revision:number}){return <Feed key={organization.id+':'+organization.membershipRole} organization={organization} revision={revision}/>;}
function Feed({organization,revision}:{organization:Organization;revision:number}){
 const [type,setType]=useState(''),[project,setProject]=useState(''),[actor,setActor]=useState(''),[attempt,retry]=useState(0),[now,setNow]=useState<number|null>(null);
 useEffect(()=>{const update=()=>setNow(Date.now());const first=setTimeout(update,0),timer=setInterval(update,60000);return()=>{clearTimeout(first);clearInterval(timer);};},[]);
 const q=new URLSearchParams({limit:'20'});if(type)q.set('type',type);if(project)q.set('projectId',project);if(actor)q.set('actorId',actor);
 const base=`/api/organizations/${organization.id}`;
 const feed=useCollectionPages(`${base}/activity?${q}`,v=>parseOrganizationActivity(v,organization.id,q),`${revision}:${attempt}`);
 const projects=useCollectionPages(`${base}/projects`,v=>parseCollection(v,p=>parseProject(p,organization.id)),`${revision}:${attempt}`);
 const members=useCollectionPages(`${base}/members`,parseMemberPage,`${revision}:${attempt}`);
 return <section className="workspace-section organization-activity" aria-label={`Activity in ${organization.name}`}><div className="workspace-section-heading"><h2>Workspace activity</h2><button className="quiet-link" onClick={()=>retry(n=>n+1)}>Refresh activity</button></div>
 <div className="activity-filters"><label>Activity type<select value={type} onChange={e=>setType(e.target.value)}><option value="">All types</option>{Object.entries(ACTIVITY_LABELS).filter(([key])=>key!=='INVITATION_ACCEPTED'||['OWNER','ADMIN'].includes(organization.membershipRole||'')).map(([key,label])=><option key={key} value={key}>{label[0].toUpperCase()+label.slice(1)}</option>)}</select></label><label>Project<select value={project} onChange={e=>setProject(e.target.value)}><option value="">All projects</option>{projects.data?.items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Actor<select value={actor} onChange={e=>setActor(e.target.value)}><option value="">All actors</option>{members.data?.items.map(m=><option key={m.id} value={m.id}>{m.fullName} · {m.role}</option>)}</select></label></div>
 {projects.data?.nextCursor&&<button className="quiet-link" disabled={projects.more} onClick={()=>void projects.loadMore()}>Load more project filters</button>}{members.data?.nextCursor&&<button className="quiet-link" disabled={members.more} onClick={()=>void members.loadMore()}>Load more actors</button>}{(projects.error||members.error)&&<p role="status">Some filter choices could not load. The unfiltered feed remains available.</p>}
 {!feed.data&&!feed.error?<p role="status">Loading recorded activity…</p>:feed.data&&!feed.data.items.length?<p className="muted-copy">No recorded activity matches these filters.</p>:null}
 <ol className="organization-activity-list">{feed.data?.items.map(event=>{const href=activityLink(event);return <li key={event.id}><span className="activity-mark" aria-hidden="true">{event.source==='TASK'?'✓':event.source==='SPRINT'?'↻':event.source==='TEAM'?'＋':'◇'}</span><div><p><strong>{event.actorName||'Unknown actor'}</strong> {ACTIVITY_LABELS[event.type]}</p>{href?<a href={href} title={event.source==='SPRINT'?'Open project to view its sprints':'Open details'}>{event.source==='TEAM'?'Workspace membership':event.taskTitle|| (event.sprintName?`${event.sprintName} · ${event.projectName}`:event.projectName)}</a>:<span className="activity-resource">{event.sprintName} · {event.projectName}</span>}<time dateTime={event.createdAt} title={new Date(event.createdAt).toLocaleString()}>{now===null?new Date(event.createdAt).toLocaleString():relativeActivityTime(event.createdAt,now)}</time></div></li>;})}</ol>
 <CollectionControls page={feed} label="activity"/><p className="activity-source-note">Task and sprint audit records; project creation metadata. Invitation acceptance is visible to workspace managers only. Project updates, member removals and role changes are not retained in an audit history. Actor names and resource labels reflect current records; deleted actors show as unknown.</p>
 </section>;
}
