"use client";
import { useEffect,useState } from "react";
import { isUuid } from "@/lib/projects";
type Typing={conversationId:string;name:string};
type State={revision:number;connected:boolean;typing:Typing[]};
type Listener=(s:State)=>void;
const active=new Map<string,{listeners:Set<Listener>;stop:()=>void;state:State}>();
function subscribe(org:string,user:string,listener:Listener){
 const key=org+':'+user;let entry=active.get(key);
 if(!entry){
  let source:EventSource|null=null,timer:ReturnType<typeof setTimeout>|undefined,closed=false,retries=0,last='';
  const listeners=new Set<Listener>();const value={listeners,state:{revision:0,connected:false,typing:[]} as State,stop:()=>{closed=true;source?.close();clearTimeout(timer);}};
  entry=value;active.set(key,value);
  const emit=(change:Partial<State>)=>{value.state={...value.state,...change};listeners.forEach(fn=>fn(value.state));};
  const connect=()=>{
   if(closed)return;
   source=new EventSource(`/api/organizations/${org}/chats/events`);
   source.onopen=()=>{retries=0;emit({connected:true,revision:value.state.revision+1});};
   source.addEventListener('change',(event)=>{
    const e=event as MessageEvent;if(e.lastEventId&&e.lastEventId===last)return;
    try{const raw=JSON.parse(e.data);if(!Array.isArray(raw.typing)||raw.typing.length>512||!raw.typing.every((v:Typing)=>isUuid(v.conversationId)&&typeof v.name==='string'&&v.name.length<=150))return;last=e.lastEventId;emit({revision:value.state.revision+1,typing:raw.typing});}catch{/* No provider body reaches the UI. */}
   });
   source.onerror=()=>{source?.close();emit({connected:false,typing:[]});timer=setTimeout(connect,Math.min(30000,1000*2**Math.min(retries++,5))*(.75+Math.random()*.25));};
  };
  connect();
 }
 entry.listeners.add(listener);listener(entry.state);
 return ()=>{entry!.listeners.delete(listener);if(!entry!.listeners.size){entry!.stop();active.delete(key);}};
}
export function useMessagingEvents(org:string,user='session'){
 const [state,setState]=useState<State>({revision:0,connected:false,typing:[]});
 useEffect(()=>subscribe(org,user,setState),[org,user]);return state;
}
