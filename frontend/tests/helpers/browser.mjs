import { createRequire } from "node:module";
import { mkdtemp, readFile, writeFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(join(root, "package.json"));
const chromeCandidates = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
let chrome;
for (const candidate of chromeCandidates) { try { await access(candidate); chrome = candidate; break; } catch {} }
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function until(check, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { const result = await check(); if (result) return result; await pause(30); }
  throw new Error(message);
}

export const chromeAvailable = !!chrome;

export async function browserFixture(t, entrySource, { headScript = "", responseHeaders = {} } = {}) {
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
  await writeFile(join(directory, "entry.tsx"), entrySource);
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
    for (const [key, value] of Object.entries(responseHeaders)) response.setHeader(key, value);
    response.setHeader("Content-Type", request.url === "/bundle.js" ? "text/javascript" : request.url === "/style.css" ? "text/css" : "text/html");
    response.end(request.url === "/bundle.js" ? await readFile(join(directory, "bundle.js")) : request.url === "/style.css" ? css.replace(/@import "tailwindcss";/, "") : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script>${headScript}</script><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`);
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
  return { evaluate, command };
}
