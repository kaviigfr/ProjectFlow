import type { ReactNode } from "react";

export function WorkspaceHeader({title,context,actions}:{title:string;context?:string;actions?:ReactNode}){
 return <header className="workspace-page-header"><div><h1>{title}</h1>{context&&<p title={context}>{context}</p>}</div>{actions&&<div className="workspace-header-actions">{actions}</div>}</header>;
}
export function WorkspaceSectionNavigation({items}:{items:{id:string;label:string}[]}){
 return <nav className="workspace-section-navigation" aria-label="Settings sections">{items.map(item=><a key={item.id} href={'#'+item.id}>{item.label}</a>)}</nav>;
}
