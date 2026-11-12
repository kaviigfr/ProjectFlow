import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { browserFixture, chromeAvailable, until, pause } from "./helpers/browser.mjs";

test("project dialogs survive StrictMode; close/cancel restore focus without writes", { skip: !chromeAvailable && "Set CHROME_PATH for browser tests", timeout: 60000 }, async t => {
  const { evaluate, command } = await browserFixture(t, `
    import React, {StrictMode} from 'react';
    import {createRoot} from 'react-dom/client';
    import {ProjectsPanel} from '@/components/projects-panel';
    window.testRequests=[];window.dialogEvents=[];window.testErrors=[];
    window.addEventListener('error',e=>window.testErrors.push(e.message));
    document.addEventListener('close',e=>window.dialogEvents.push({type:'close',open:e.target.open,connected:e.target.isConnected}),true);
    window.fetch=async(url,options={})=>{
      window.testRequests.push({url:String(url),method:options.method||'GET'});
      if(options.method && options.method!=='GET')throw Error('Writes forbidden in interaction test');
      return Response.json([]);
    };
    ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));
    window.testWorkspace=(role='OWNER',id='11111111-1111-4111-8111-111111111111')=>root.render(
      <StrictMode><div className='dashboard'><ProjectsPanel key={id+role} organization={{id,name:'Test workspace',slug:'test-workspace',membershipRole:role}} /></div></StrictMode>);
    window.testWorkspace();
  `);
  await until(() => evaluate(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('New Project'))`), "New Project button did not render");
  const open = async label => {
    await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(label)})).click()`);
    await pause(200); // Let the native queued close event run after StrictMode effect replay.
    const diagnostics = await evaluate(`({open:!!document.querySelector('dialog:modal'),events:window.dialogEvents,errors:window.testErrors})`);
    assert.equal(diagnostics.open, true, `Dialog disappeared: ${JSON.stringify(diagnostics)}`);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('dialog')).display !== 'none' && document.querySelector('dialog').getBoundingClientRect().height > 100`), true);
    assert.equal(await evaluate(`document.activeElement.tagName`), "INPUT");
  };
  await open("New Project");
  await evaluate(`document.querySelector('[aria-label="Close project dialog"]').click()`);
  await until(() => evaluate(`!document.querySelector('dialog')`), "Close did not dismiss dialog");
  assert.equal(await evaluate(`document.activeElement.textContent.includes('New Project')`), true);
  await open("New Project");
  await evaluate(`[...document.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='Cancel').click()`);
  await until(() => evaluate(`!document.querySelector('dialog')`), "Cancel did not dismiss dialog");
  await open("Create your first project");
  await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(() => evaluate(`!document.querySelector('dialog')`), "Escape did not dismiss dialog");
  assert.equal(await evaluate(`document.body.style.overflow`), "");
  await evaluate(`window.testWorkspace('MEMBER')`);
  await until(() => evaluate(`document.querySelector('.projects-access-note')?.textContent.includes('Read-only')`), "MEMBER state did not render");
  assert.equal(await evaluate(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('New Project'))`), false);
  await evaluate(`window.testWorkspace('ADMIN','44444444-4444-4444-8444-444444444444')`);
  await until(() => evaluate(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('New Project'))`), "ADMIN cannot create");
  await open("New Project");
  await evaluate(`window.testWorkspace('OWNER','11111111-1111-4111-8111-111111111111')`);
  await until(() => evaluate(`!document.querySelector('dialog')`), "Workspace change did not dismiss old dialog");
  const requests = await evaluate(`window.testRequests`);
  assert.ok(requests.every(request => request.method === "GET"));
  assert.ok(requests.some(request => request.url.includes("44444444-4444-4444-8444-444444444444/projects")));
  assert.deepEqual(await evaluate(`window.testErrors`), []);
});
