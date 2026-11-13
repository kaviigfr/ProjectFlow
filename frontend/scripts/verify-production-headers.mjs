// Starts a NEW isolated preview, never an existing application process. No Supabase configuration needed.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const directory=process.env.PROJECTFLOW_PREVIEW_DIR||root;
const preview=spawn(process.execPath,[resolve(root,'node_modules/next/dist/bin/next'),'start','--hostname','127.0.0.1','--port','0'],{
 cwd:directory,env:{...process.env,NODE_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'',NEXT_PUBLIC_API_URL:'http://127.0.0.1:9',NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe'],
});
let output='';for(const stream of [preview.stdout,preview.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-12000)});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 let base;const deadline=Date.now()+30000;
 while(Date.now()<deadline){
  if(preview.exitCode!==null)throw Error('Isolated Next preview exited before validation.');
  const match=output.match(/http:\/\/(?:localhost|127\.0\.0\.1):(\d+)/);if(match){base='http://127.0.0.1:'+match[1];try{await fetch(base,{redirect:'manual'});break}catch{}}
  await pause(50);
 }
 if(!base)throw Error('Isolated Next preview did not start.');
 const staticFiles=await readdir(resolve(directory,'.next/static'),{recursive:true});const script=staticFiles.find(f=>f.endsWith('.js'));
 assert.ok(script,'Missing production script');
 for(const path of ['/','/login','/register','/invitations/accept','/dashboard','/api/organizations','/does-not-exist','/_next/static/'+script]){
  const response=await fetch(base+path,{redirect:'manual'});
  const h=response.headers,csp=h.get('content-security-policy');
  assert.ok(csp?.includes("frame-ancestors 'none'"),path);assert.ok(csp.includes("default-src 'self'"),path);assert.ok(!csp.includes('unsafe-eval'),path);
  assert.equal(h.get('x-frame-options'),'DENY',path);assert.equal(h.get('x-content-type-options'),'nosniff',path);assert.equal(h.get('referrer-policy'),'no-referrer',path);assert.ok(h.get('permissions-policy')?.includes('camera=()'),path);
  assert.ok(!csp.includes(','),'Duplicate CSP values');assert.equal(h.get('x-powered-by'),null,path);await response.arrayBuffer();
 }
 console.log('Production headers: 8 route/redirect/error/API/static responses passed.');
}finally{
 if(preview.exitCode===null){const exited=new Promise(resolve=>preview.once('exit',resolve));preview.kill('SIGTERM');await exited;}
}
