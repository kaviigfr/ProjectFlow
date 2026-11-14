import { createRequire } from "node:module";
import { mkdtemp, readFile, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { bounded, trackBrowser, devToolsConnection, cleanupBrowserFixture } from "./browser-lifecycle.mjs";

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

// Find readiness and click in one browser evaluation, avoiding a stale element
// between separate probes. A missing/disabled control must eventually fail.
export async function clickButton(evaluate, label, { prefix = false, timeout = 10000 } = {}) {
  await until(() => evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(button => {
      const text = button.textContent.trim();
      return ${JSON.stringify(prefix)} ? text.startsWith(${JSON.stringify(label)}) : text === ${JSON.stringify(label)};
    });
    if (!button || button.disabled) return false;
    button.click(); return true;
  })()`), `Button not ready: ${label}`, timeout);
}

export const chromeAvailable = !!chrome;

export async function browserFixture(t, entrySource, { headScript = "", responseHeaders = {} } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "projectflow-dialog-test-"));
  let server, browser, connection, lifecycle, closing;
  const close = () => closing ??= cleanupBrowserFixture({
    directory,
    stopBrowser: () => lifecycle?.stop(connection ? () => connection.command('Browser.close') : undefined),
    closeConnection: () => connection?.close(),
    closeServer: async () => {
      if (!server?.listening) return;
      const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      server.closeIdleConnections(); server.closeAllConnections();
      await bounded(closed, 5000, 'Fixture HTTP server did not close');
    },
  });
  t.after(close);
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
  await new Promise((resolve, reject) => compiler.run((error, stats) => compiler.close(closeError => {
    if (error || closeError || stats.hasErrors()) reject(error || closeError || new Error(stats.toString({ all: false, errors: true }))); else resolve();
  })));
  const css = await readFile(join(root, "src/app/globals.css"), "utf8");
  const bundle = await readFile(join(directory, "bundle.js"));
  server = createServer((request, response) => {
    for (const [key, value] of Object.entries(responseHeaders)) response.setHeader(key, value);
    response.setHeader("Content-Type", request.url === "/bundle.js" ? "text/javascript" : request.url === "/style.css" ? "text/css" : "text/html");
    response.end(request.url === "/bundle.js" ? bundle : request.url === "/style.css" ? css.replace(/@import "tailwindcss";/, "") : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script>${headScript}</script><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-background-networking", "--disable-default-apps", "--disable-extensions", "--disable-sync", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${join(directory, "browser")}`, "about:blank"], { detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe"] });
  lifecycle = trackBrowser(browser);
  let browserErrors = "";
  browser.stderr.on("data", chunk => { browserErrors = (browserErrors + chunk.toString()).slice(-2000); });
  let lastProbeError;
  const page = await until(async () => {
    if (lifecycle.error) throw lifecycle.error;
    if (lifecycle.closed) throw new Error("Chrome exited during startup");
    try {
      const port = (await readFile(join(directory, "browser/DevToolsActivePort"), "utf8")).split("\n")[0];
      const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2000) });
      if (!response.ok) throw new Error(`DevTools probe returned HTTP ${response.status}`);
      const pages = await response.json();
      return pages.find(page => page.type === "page") || false;
    } catch (error) { lastProbeError = error; return false; }
  }, "Chrome did not expose a page target", 20000).catch(error => {
    throw new Error(`${error.message}: ${lastProbeError?.message || ''}: ${browserErrors}`);
  });
  connection = devToolsConnection(new WebSocket(page.webSocketDebuggerUrl));
  await connection.ready;
  const command = (method, params = {}) => connection.command(method, params);
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  await command("Page.navigate", { url: `http://127.0.0.1:${server.address().port}` });
  return { evaluate, command, close, directory };
}
