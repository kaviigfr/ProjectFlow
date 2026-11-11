import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserFixture, chromeAvailable, until } from './helpers/browser.mjs';
import { themeScript } from '../src/lib/theme.ts';
test('appearance persistence, live system preference, keyboard, tab sync and dialogs', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {AppearanceSetting,ThemeSync} from '@/components/appearance-setting';
 import {WorkspaceDialog} from '@/components/workspace-dialog';
 window.errors=[];window.addEventListener('error',e=>window.errors.push(e.message));
 function App(){const [open,setOpen]=React.useState(false);return <><ThemeSync/><div className="dashboard"><main style={{width:'100%',padding:20}}><AppearanceSetting/><button onClick={()=>setOpen(true)}>Open dialog</button>{open&&<WorkspaceDialog title="Task" pending={false} onClose={()=>setOpen(false)}><form className="project-form"><label>Title<input defaultValue="Review theme"/></label><textarea defaultValue="Context"/><select><option>In progress</option></select></form></WorkspaceDialog>}<article className="task-card"><button className="task-title-button">Task title</button><p className="task-card-description">Readable description</p></article><p className="project-error">Something needs attention</p><section className="auth-panel"><label>Email<input className="auth-test-input" type="email" defaultValue="test@example.test" /></label></section></main></div></>};
 createRoot(document.getElementById('root')).render(<App/>);`,{headScript:themeScript});
 const theme=()=>evaluate('document.documentElement.dataset.theme');
 const choose=async value=>{await evaluate(`document.querySelector('input[value="${value}"]').click()`);await until(()=>evaluate(`document.querySelector('input[value="${value}"]').checked`),'selection failed')};
 const system=async value=>{
   await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value}]});
   // Let Chrome report each media change before applying the next override;
   // otherwise rapid dark/light overrides can coalesce within one frame.
   await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 };
 await until(()=>evaluate('!!document.querySelector(".appearance-option")'),'no controls');
 assert.equal(await theme(),'dark');await choose('light');assert.equal(await theme(),'light');
 assert.equal(await evaluate('localStorage.getItem("projectflow.appearance")'),'light');
 await command('Page.reload');await until(()=>evaluate('!!document.querySelector("input[value=light]:checked")'),'preference not restored');
 assert.equal(await theme(),'light');await system('dark');assert.equal(await theme(),'light');
 await choose('system');await until(async()=>await theme()==='dark','system dark failed');
 await system('light');await until(async()=>await theme()==='light','live system change failed');
 await choose('dark');await system('dark');await system('light');assert.equal(await theme(),'dark');
 await evaluate(`window.dispatchEvent(new StorageEvent('storage',{key:'projectflow.appearance',newValue:'light'}))`);
 await until(async()=>await theme()==='light','tab sync failed');
 await evaluate(`document.querySelector('input[value=light]').focus()`);
 for(const type of ['keyDown','keyUp']) await command('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 await until(()=>evaluate('document.querySelector("input[value=system]").checked'),'keyboard failed');
 await choose('light');await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Open dialog').click()`);
 await until(()=>evaluate('!!document.querySelector("dialog[open]")'),'dialog failed');
 assert.equal(await evaluate('getComputedStyle(document.querySelector("dialog")).colorScheme'),'light');
 assert.equal(await evaluate('getComputedStyle(document.querySelector("dialog input")).backgroundColor'),'rgb(246, 245, 249)');
 for (const mode of ['light', 'dark']) {
 await choose(mode);
 const ratios=await evaluate(`(()=>{
 const rgb=c=>c.match(/[\\d.]+/g).map(Number);
 const lum=a=>{a=a.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return a[0]*.2126+a[1]*.7152+a[2]*.0722};
 return ['.task-title-button','.task-card-description','.project-error','dialog input','.auth-test-input'].map(sel=>{
 const node=document.querySelector(sel),layers=[];let e=node;
 while(e){layers.unshift(rgb(getComputedStyle(e).backgroundColor));e=e.parentElement}
 let bg=[255,255,255];for(const c of layers){const alpha=c[3]??1;bg=bg.map((v,i)=>c[i]*alpha+v*(1-alpha))}
 const f=lum(rgb(getComputedStyle(node).color)),b=lum(bg);return [sel,(Math.max(f,b)+.05)/(Math.min(f,b)+.05)];});})()`);
 for(const [selector,ratio] of ratios) assert.ok(ratio>=4.5,mode+' '+selector+': '+ratio);
 const borderContrast=await evaluate(`(()=>{
   const lum=c=>{const a=c.match(/[\\d.]+/g).slice(0,3).map(v=>{v=Number(v)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return a[0]*.2126+a[1]*.7152+a[2]*.0722};
   const style=getComputedStyle(document.querySelector('.auth-test-input'));
   const a=lum(style.borderTopColor),b=lum(style.backgroundColor);
   return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
 })()`);
 assert.ok(borderContrast>=3,mode+' auth input border: '+borderContrast);
 }
 await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await until(()=>evaluate('!document.querySelector("dialog[open]")'),'Escape did not close');
 await choose('light');
 await command('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
 assert.ok(await evaluate('document.documentElement.scrollWidth <= 375'),'mobile overflow');
 await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".task-title-button")).transitionDuration'),'0s');
 const screenshot=await command('Page.captureScreenshot',{format:'png'});
 await writeFile('/tmp/projectflow-appearance-light.png',Buffer.from(screenshot.data,'base64'));
 // Storage failures must not prevent in-memory switching.
 await evaluate(`Storage.prototype.setItem=()=>{throw Error('blocked')}`);
 await choose('dark');assert.equal(await theme(),'dark');
 await evaluate(`window.dispatchEvent(new StorageEvent('storage',{key:null,newValue:null}))`);
 await until(()=>evaluate('document.querySelector("input[value=dark]").checked'),'cleared preference failed');
 assert.deepEqual(await evaluate('window.errors'),[]);
});

test('saved light appearance hydrates server markup without mismatches', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {renderToString} from 'react-dom/server';import {hydrateRoot} from 'react-dom/client';
 import {AppearanceSetting,ThemeSync} from '@/components/appearance-setting';
 window.hydrationErrors=[];console.error=(...args)=>window.hydrationErrors.push(args.map(String).join(' '));
 const app=<><ThemeSync/><div className="dashboard"><AppearanceSetting/></div></>;
 const root=document.getElementById('root');root.innerHTML=renderToString(app);
 window.beforeHydration=document.documentElement.dataset.theme;
 hydrateRoot(root,app,{onRecoverableError:error=>window.hydrationErrors.push(error.message)});
 `,{headScript:`localStorage.setItem('projectflow.appearance','light');${themeScript}`});
 await until(()=>evaluate('!!document.querySelector("input[value=light]:checked")'),'light preference did not hydrate');
 assert.equal(await evaluate('window.beforeHydration'),'light');
 assert.equal(await evaluate('document.documentElement.dataset.theme'),'light');
 assert.deepEqual(await evaluate('window.hydrationErrors'),[]);
});
