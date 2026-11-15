#!/usr/bin/env python3
"""Linux CI fallback: remove only one explicitly recorded, labeled E2E run."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ownership_file", type=Path)
    options = parser.parse_args()
    if not options.ownership_file.exists():
        print("No E2E ownership manifest; no cleanup actions.")
        return
    owner = json.loads(options.ownership_file.read_text())
    run_id = owner["runId"]
    if not re.fullmatch(r"[a-f0-9]{12}", run_id):
        raise RuntimeError("Invalid run ownership")
    if owner.get("completed"):
        print("Primary E2E cleanup already completed.")
        return
    directory = Path(owner["directory"])
    if directory.is_symlink() or not directory.name.startswith("projectflow-auth-spike-") or directory.parent.resolve() != Path(tempfile.gettempdir()).resolve():
        raise RuntimeError("Invalid owned workspace")
    if directory.exists() and json.loads((directory / "owner.json").read_text()).get("runId") != run_id:
        raise RuntimeError("Workspace ownership mismatch")
    marker = ("PROJECTFLOW_E2E_RUN_ID=" + run_id).encode()
    if not Path('/proc').is_dir():
        raise RuntimeError("Fallback process fencing requires Linux /proc")
    def marked(pid):
        try:
            return marker in (Path('/proc') / str(pid) / 'environ').read_bytes().split(b'\0')
        except (OSError, PermissionError):
            return False
    groups = set()
    for process in Path('/proc').iterdir():
        if process.name.isdigit():
            pid = int(process.name)
            if pid != os.getpid() and marked(pid):
                try:
                    group = os.getpgid(pid)
                    if group != os.getpgrp():
                        groups.add(group)
                        os.killpg(group, signal.SIGTERM)
                except ProcessLookupError:
                    pass
    def owned_group(group):
        for entry in Path('/proc').iterdir():
            if entry.name.isdigit() and marked(int(entry.name)):
                try:
                    if os.getpgid(int(entry.name)) == group:
                        return True
                except ProcessLookupError:
                    pass
        return False
    deadline = time.monotonic() + 5
    while any(owned_group(group) for group in groups) and time.monotonic() < deadline:
        time.sleep(0.1)
    for pid in groups:
        if owned_group(pid):
            try:
                os.killpg(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
    deadline = time.monotonic() + 5
    while any(owned_group(group) for group in groups) and time.monotonic() < deadline:
        time.sleep(0.1)
    if any(owned_group(group) for group in groups):
        raise RuntimeError("Owned processes remained; workspace retained")
    def docker(*args, required=True):
        result = subprocess.run(['docker', *args], capture_output=True, text=True, timeout=30)
        if required and result.returncode:
            raise RuntimeError("Owned Docker cleanup command failed")
        return result
    docker('info')
    base = 'projectflow-auth-spike-' + run_id
    for kind, name in [('container', base + '-' + suffix) for suffix in ['gateway', 'auth', 'db']] + [('volume', base + '-data'), ('network', base), ('network', base + '-loopback')]:
        field = '.Config.Labels' if kind == 'container' else '.Labels'
        result = docker(kind, 'inspect', name, '--format', '{{index ' + field + ' "projectflow.auth-feasibility"}}', required=False)
        if result.returncode == 0:
            if result.stdout.strip() != run_id:
                raise RuntimeError("Docker ownership mismatch; resource retained")
            docker(kind, 'rm', *(['-f'] if kind == 'container' else []), name)
    if directory.exists():
        shutil.rmtree(directory)
    owner['completed'] = True
    options.ownership_file.write_text(json.dumps(owner))
    print("Fallback E2E cleanup completed for the recorded run only.")


if __name__ == '__main__':
    main()
