export const collectionPage = items => ({ items, nextCursor: null, totalCount: items.length });
export const memberPage = items => ({ ...collectionPage(items), memberCount: items.length, ownerCount: items.filter(m => m.role === 'OWNER').length, q: '' });
// Adapt legacy in-memory browser datasets only; real product clients require page envelopes.
export const collectionPageFixture = `
const legacyCollectionFetch=window.fetch;
window.fetch=async(url,options={})=>{
 const u=new URL(url,location.origin),path=u.pathname;
 if((options.method||'GET')!=='GET'||!(/\\/(organizations|projects|members|invitations|history)$/.test(path))) return legacyCollectionFetch(url,options);
 const response=await legacyCollectionFetch(path,options);if(!response.ok)return response;
 const raw=await response.json();if(!Array.isArray(raw))return Response.json(raw);
 const q=(u.searchParams.get('q')||'').trim().toLowerCase();
 const matches=path.endsWith('/members')?raw.filter(m=>m.fullName.toLowerCase().includes(q)):raw;
 const start=u.searchParams.has('cursor')?Number(atob(u.searchParams.get('cursor'))):0,limit=Number(u.searchParams.get('limit')||20);
 const page={items:matches.slice(start,start+limit),nextCursor:start+limit<matches.length?btoa(String(start+limit)).replace(/=/g,''):null,totalCount:matches.length};
 if(path.endsWith('/members'))Object.assign(page,{memberCount:raw.length,ownerCount:raw.filter(m=>m.role==='OWNER').length,q});
 return Response.json(page);
};
`;
