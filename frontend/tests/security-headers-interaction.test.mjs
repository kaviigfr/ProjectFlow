import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until} from './helpers/browser.mjs';
import {securityHeaders} from '../src/lib/security-headers.ts';
import {themeScript} from '../src/lib/theme.ts';
test('browser enforces production CSP while bundled UI, inline theme and styles remain functional', {skip:!chromeAvailable,timeout:60000}, async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';
 setTimeout(()=>{try{eval('window.evalExecuted=true')}catch{};window.evalAttempted=true},100);
 window.violations=[];document.addEventListener('securitypolicyviolation',event=>window.violations.push({directive:event.effectiveDirective,blocked:event.blockedURI}));
 createRoot(document.getElementById('root')).render(<button id="working" style={{color:'rgb(1, 2, 3)'}} onClick={()=>document.querySelector('#working').textContent='Clicked'}>Ready</button>);
 `,{headScript:themeScript,responseHeaders:Object.fromEntries(securityHeaders({production:true}).map(h=>[h.key,h.value]))});
 await until(()=>evaluate(`!!document.querySelector('#working')`),'self-hosted UI did not hydrate');
 assert.equal(await evaluate(`document.documentElement.dataset.theme`),'dark');
 assert.equal(await evaluate(`getComputedStyle(document.querySelector('#working')).color`),'rgb(1, 2, 3)');
 await evaluate(`document.querySelector('#working').click()`);assert.equal(await evaluate(`document.querySelector('#working').textContent`),'Clicked');
 await evaluate(`const script=document.createElement('script');script.src='https://blocked.example.test/payload.js';document.head.append(script);const object=document.createElement('object');object.data='https://blocked.example.test/file';document.body.append(object);window.fetchBlocked=fetch('https://blocked.example.test/api').then(()=>false,()=>true);`);
 await until(()=>evaluate(`window.violations.some(v=>v.directive==='script-src-elem') && window.violations.some(v=>v.directive==='connect-src')`),'CSP violations not observed');
 await until(()=>evaluate('window.evalAttempted===true'),'page eval check did not run');
 assert.equal(await evaluate('window.evalExecuted===true'),false);assert.equal(await evaluate('window.fetchBlocked'),true);
});
