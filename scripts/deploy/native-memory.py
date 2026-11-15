#!/usr/bin/env python3
"""Manual native Linux AMD64 capacity probe. Outputs only allowlisted diagnostics."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import sys
import time

from native_memory_support import (LABEL, LIMIT, artifact, cleanup, command, docker,
                                   memory_verdict, native_platform, write_json)


def verify_ci(run_id):
    if not run_id.isdigit():
        raise RuntimeError('Numeric source CI run ID required')
    repository = os.environ['GITHUB_REPOSITORY']
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository):
        raise RuntimeError('Invalid repository')
    run = json.loads(command(['gh', 'api', 'repos/' + repository + '/actions/runs/' + run_id]))
    if (run.get('conclusion') != 'success' or run.get('status') != 'completed'
            or run.get('head_sha') != os.environ['GITHUB_SHA']
            or run.get('path') != '.github/workflows/security-ci.yml'
            or run.get('event') != 'push' or run.get('head_branch') != 'main'):
        raise RuntimeError('Successful same-commit main security CI required')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['verify-source', 'verify-artifact', 'run', 'cleanup'])
    parser.add_argument('--source-run-id', default='')
    parser.add_argument('--manifest', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    try:
        if args.mode == 'verify-source':
            verify_ci(args.source_run_id)
        elif args.mode == 'verify-artifact':
            native_platform()
            root = Path(__file__).resolve().parents[2]
            jars = list((root / 'backend/target').glob('*.jar'))
            if len(jars) != 1 or jars[0].name != 'backend-0.0.1-SNAPSHOT.jar':
                raise RuntimeError('Unexpected artifact inventory')
            proof = artifact(jars[0], root / 'backend/target/backend.commit', os.environ['GITHUB_SHA'], root)
            proof.update({'host': 'Linux/x86_64', 'sourceRunId': args.source_run_id})
            write_json(args.output / 'provenance.json', proof)
        elif args.mode == 'cleanup':
            result = cleanup(args.manifest)
            write_json(args.output / 'fallback-cleanup.json', result)
            if not result['completed']:
                raise RuntimeError('Cleanup incomplete')
        else:
            from native_memory_fixture import run
            return run(args.manifest, args.output)
        print('Native memory prerequisite/cleanup completed.')
        return 0
    except Exception:
        # No subprocess errors, URL values, env files, log bodies or token strings.
        write_json(args.output / (args.mode + '-error.json'), {'verdict': 'FAIL' if args.mode == 'cleanup' else 'UNVERIFIED', 'stage': args.mode})
        print('Native memory operation incomplete; inspect sanitized diagnostics.', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
