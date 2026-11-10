import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { mkdtemp, readFile, writeFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));
const chromeCandidates = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
let chrome;
for (const candidate of chromeCandidates) { try { await access(candidate); chrome = candidate; break; } catch {} }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { const result = await check(); if (result) return result; await pause(30); }
  throw new Error(message);
}

test("project dialogs survive StrictMode; close/cancel restore focus without writes", { skip: !chrome && "Set CHROME_PATH to run native-dialog interaction tests", timeout: 60000 }, async t => {
  // Exercise the real components in a separate browser profile. All requests are
  // stubbed locally; this harness never contacts Next.js, Supabase or Spring Boot.
  const directory = await mkdtemp(join(tmpdir(), "projectflow-dialog-test-"));
  let server, browser, socket;
  t.after(async () => {
    socket?.close();
    if (browser && browser.exitCode === null) {
      const exited = new Promise(resolve => browser.once("exit", resolve));
      browser.kill(); await exited;
    }
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const loader = join(directory, "typescript.cjs");
  await writeFile(loader, `const ts=require(${JSON.stringify(require.resolve("typescript"))});module.exports=function(source){return ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;};`);
  await writeFile(join(directory, "navigation.js"), "export const useRouter=()=>({refresh(){}});");
  await writeFile(join(directory, "entry.tsx"), `
    import React, {StrictMode} from 'react';
    import {createRoot} from 'react-dom/client';
    import {ProjectsPanel} from ${JSON.stringify(join(root, "src/components/projects-panel.tsx"))};
    window.testRequests=[];window.dialogEvents=[];window.testErrors=[];
    window.addEventListener('error',e=>window.testErrors.push(e.message));
    document.addEventListener('close',e=>window.dialogEvents.push({type:'close',open:e.target.open,connected:e.target.isConnected}),true);
    window.fetch=async(url,options={})=>{
      window.testRequests.push({url:String(url),method:options.method||'GET'});
      if(options.method && options.method!=='GET')throw Error('Writes forbidden in interaction test');
      return Response.json([]);
    };
    const root=createRoot(document.getElementById('root'));
    window.testWorkspace=(role='OWNER',id='11111111-1111-4111-8111-111111111111')=>root.render(
      <StrictMode><div className='dashboard'><ProjectsPanel key={id+role} organization={{id,name:'Test workspace',slug:'test-workspace',membershipRole:role}} /></div></StrictMode>);
    window.testWorkspace();
  `);
  const { webpack } = require("next/dist/compiled/webpack/webpack");
  const compiler = webpack({ mode: "development", devtool: false, entry: join(directory, "entry.tsx"),
    output: { path: directory, filename: "bundle.js" },
    resolve: { extensions: [".tsx", ".ts", ".js"], modules: [join(root, "node_modules")], alias: { "@": join(root, "src"), "next/navigation": join(directory, "navigation.js") } },
    module: { rules: [{ test: /\.tsx?$/, use: loader, exclude: /node_modules/ }] },
  });
  await new Promise((resolve, reject) => compiler.run((error, stats) => compiler.close(() => {
    if (error || stats.hasErrors()) reject(error || new Error(stats.toString({ all: false, errors: true }))); else resolve();
  })));
  const css = await readFile(join(root, "src/app/globals.css"), "utf8");
  server = createServer(async (request, response) => {
    response.setHeader("Content-Type", request.url === "/bundle.js" ? "text/javascript" : request.url === "/style.css" ? "text/css" : "text/html");
    response.end(request.url === "/bundle.js" ? await readFile(join(directory, "bundle.js")) : request.url === "/style.css" ? css.slice(css.indexOf("/* Phase 5B")) : '<!doctype html><html><head><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-background-networking", "--disable-default-apps", "--disable-extensions", "--disable-sync", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${join(directory, "browser")}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let browserErrors = "";
  browser.stderr.on("data", chunk => { browserErrors = (browserErrors + chunk.toString()).slice(-2000); });
  const port = await until(async () => { try { return (await readFile(join(directory, "browser/DevToolsActivePort"), "utf8")).split("\n")[0]; } catch { return false; } }, "Chrome did not start", 20000).catch(error => { throw new Error(`${error.message}: ${browserErrors}`); });
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener("open", resolve, { once: true }));
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence; pending.set(id, response => response.error ? reject(Error(response.error.message)) : resolve(response.result));
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  await command("Page.navigate", { url: `http://127.0.0.1:${server.address().port}` });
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
