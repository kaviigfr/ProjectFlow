"use client";
import Link from "next/link";
import type {Organization} from "@/lib/dashboard-data";
import {parseCollection,parseMemberPage} from "@/lib/collection-pagination";
import {parseProject} from "@/lib/projects";
import {OrganizationActivityFeed} from "./organization-activity-feed";
import {useCollectionPages} from "./use-collection-pages";

export function WorkspaceOverview({organization,organizationCount,revision}:{organization?:Organization;organizationCount:number|null;revision:number}){
 const projects=useCollectionPages(`/api/organizations/${organization?.id}/projects`,v=>parseCollection(v,item=>organization?parseProject(item,organization.id):null),revision,!!organization);
 const members=useCollectionPages(`/api/organizations/${organization?.id}/members`,parseMemberPage,revision,!!organization);
 const projectUrl=organization?`/dashboard?view=projects&organizationId=${organization.id}`:'/dashboard?view=projects';
 return <section className="workspace-overview" aria-label="Workspace overview"><div className="workspace-kpis">
  {[{label:'Projects',value:organization?projects.data?.totalCount??'—':'—'},{label:'Members',value:organization?members.data?.memberCount??'—':'—'},{label:'Your workspaces',value:organizationCount??'—'},{label:'Your role',value:organization?.membershipRole??'—'}].map(k=><div className="workspace-kpi" key={k.label}><span>{k.label}</span><strong>{k.value}</strong></div>)}
 </div><div className="workspace-overview-columns"><section className="workspace-section"><div className="workspace-section-heading"><h2>Workspace projects</h2><Link href={projectUrl}>View projects →</Link></div>
 {!organization?<p className="muted-copy">Create or select a workspace to see its projects.</p>:projects.error?<div role="alert"><p>Projects could not load.</p><button className="dashboard-button subtle" onClick={projects.retry}>Retry projects</button></div>:!projects.data?<p role="status">Loading projects…</p>:!projects.data.items.length?<div className="workspace-empty"><h3>Make room for your next project.</h3><p>Projects created in this workspace will appear here.</p><Link className="dashboard-button subtle" href={projectUrl}>Open projects</Link></div>:<><ul className="workspace-project-summaries">{projects.data.items.slice(0,6).map(p=><li key={p.id}><Link href={projectUrl+'&projectId='+p.id}><strong>{p.name}</strong><span>{p.description||'No description yet'}</span></Link><span className="project-status">{p.status.replaceAll('_',' ')}</span></li>)}</ul><p className="muted-copy">Showing up to six projects from the current page.</p></>}
 </section><section className="workspace-section"><div className="workspace-section-heading"><h2>Workspace access</h2></div><p className="muted-copy">{organization?`Working in ${organization.name}.`:'Choose a workspace to get started.'} Access follows your current membership.</p><dl className="settings-facts"><div><dt>Membership</dt><dd>{organization?.membershipRole||'No workspace selected'}</dd></div><div><dt>Directory</dt><dd>{members.error?'Temporarily unavailable':organization?members.data?`${members.data.memberCount} members`:'Loading…':'Select a workspace'}</dd></div></dl><div className="workspace-quick-links"><Link href="/dashboard?view=team">Manage your team →</Link><Link href="/dashboard?view=messages">Open messages →</Link><Link href="/dashboard?view=settings">Workspace settings →</Link></div></section></div>{organization&&<OrganizationActivityFeed organization={organization} revision={revision}/>}</section>;
}
