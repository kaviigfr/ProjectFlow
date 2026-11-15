#!/usr/bin/env python3
"""One bounded Playwright-managed Chromium installation; no system fallback."""
import argparse
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import random
import zipfile

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "frontend/.cache/ms-playwright"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--with-deps", action="store_true", help="Install required Linux system packages too")
    options = parser.parse_args()
    frontend = ROOT / "frontend"
    version = json.loads((frontend / "node_modules/@playwright/test/package.json").read_text())["version"]
    if version != "1.58.2":
        raise SystemExit("Install the locked Playwright version first.")
    CACHE.mkdir(parents=True, exist_ok=True)
    env = {k: os.environ[k] for k in ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL"] if k in os.environ}
    env.update(PLAYWRIGHT_BROWSERS_PATH=str(CACHE), PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT="30000")
    # Exercise the actual pinned extractor before any large download. On the
    # observed Node 26 runtime a large entry was truncated and never resolved.
    with tempfile.TemporaryDirectory(prefix="projectflow-playwright-zip-") as temporary:
        probe = Path(temporary)
        with zipfile.ZipFile(probe / "fixture.zip", "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("large.bin", random.Random(42).randbytes(2_000_000))
            archive.writestr("tail.txt", "complete")
        code = """const fs=require('node:fs');
const timer=setTimeout(()=>{process.exitCode=1},8000);
require(process.argv[1]).extract(process.argv[2],{dir:process.argv[3]}).then(()=>{
  clearTimeout(timer);
  if(fs.statSync(process.argv[3]+'/large.bin').size!==2000000 || fs.readFileSync(process.argv[3]+'/tail.txt','utf8')!=='complete') process.exitCode=1;
  else console.log('ZIP-PREFLIGHT-PASS');
}).catch(()=>{clearTimeout(timer);process.exitCode=1});"""
        try:
            result = subprocess.run(["node", "-e", code, str(frontend / "node_modules/playwright-core/lib/zipBundle.js"), str(probe / "fixture.zip"), str(probe / "out")], env=env, capture_output=True, text=True, timeout=10)
            valid = result.returncode == 0 and result.stdout.strip() == "ZIP-PREFLIGHT-PASS"
        except subprocess.TimeoutExpired:
            valid = False
        if not valid:
            print("Pinned Playwright ZIP extraction preflight FAILED; no browser download attempted. Use the CI Node 24 runtime and diagnose before retrying.")
            return 1
    command = ["node", str(frontend / "node_modules/@playwright/test/cli.js"), "install", "--only-shell", "chromium"]
    if options.with_deps:
        command.append("--with-deps")
    child = subprocess.Popen(command, env=env, cwd=frontend, start_new_session=True)
    def cancel(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, cancel)
    try:
        code = child.wait(timeout=240)
        if code:
            # A parent error (including a stale cache lock) must not leave the
            # extraction subprocess alive. This is our fresh process group.
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        print("Managed Chromium installer exit:", code)
        return code
    except (subprocess.TimeoutExpired, KeyboardInterrupt):
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        os.killpg(child.pid, signal.SIGTERM)
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait(timeout=5)
        print("Managed Chromium installation interrupted or exceeded 240 seconds; no fallback used.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
