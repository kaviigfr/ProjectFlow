"""Native-memory gate, artifact provenance and ownership-fenced cleanup. No secrets logged."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tempfile
import zipfile

LABEL = 'projectflow.native-memory'
LIMIT = 512 * 1024 * 1024


def command(args, data=None, env=None, timeout=30):
    # Captured output stays in memory. Never propagate a subprocess exception containing input.
    try:
        result = subprocess.run(args, input=data, text=True, capture_output=True, env=env, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        raise RuntimeError('Bounded command unavailable') from None
    if result.returncode:
        raise RuntimeError('Bounded command failed')
    return result.stdout.strip()


def docker(*args):
    return command(['docker', *args])


def write_json(path, data):
    path = Path(path)
    temporary = path.with_name(path.name + '.new')
    temporary.write_text(json.dumps(data, indent=2) + '\n')
    temporary.chmod(0o600)
    temporary.replace(path)


def native_platform():
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        raise RuntimeError('Native Linux X64 runner required')
    if docker('info', '--format', '{{.Architecture}}') not in ('x86_64', 'amd64'):
        raise RuntimeError('Native AMD64 Docker daemon required')


def artifact(jar, commit, expected, root):
    if not re.fullmatch(r'[0-9a-f]{40}', expected) or Path(commit).read_text().strip() != expected:
        raise RuntimeError('Artifact commit mismatch')
    with zipfile.ZipFile(jar) as archive:
        manifest = archive.read('META-INF/MANIFEST.MF').decode()
        if ('Main-Class: org.springframework.boot.loader.launch.JarLauncher' not in manifest
                or 'Start-Class: com.projectflow.backend.BackendApplication' not in manifest):
            raise RuntimeError('Invalid application launcher')
        if [n for n in archive.namelist() if n.endswith('/BackendApplication.class')] != [
                'BOOT-INF/classes/com/projectflow/backend/BackendApplication.class']:
            raise RuntimeError('Invalid application class inventory')
        if archive.read('META-INF/maven/com.projectflow/backend/pom.xml') != (root / 'backend/pom.xml').read_bytes():
            raise RuntimeError('Artifact dependency configuration mismatch')
        for resource in ['application.properties', 'application-free.properties']:
            if archive.read('BOOT-INF/classes/' + resource) != (root / 'backend/src/main/resources' / resource).read_bytes():
                raise RuntimeError('Artifact runtime configuration mismatch')
    return {'commit': expected, 'jarSha256': hashlib.sha256(Path(jar).read_bytes()).hexdigest()}


def memory_verdict(report):
    """Incomplete data is never a PASS; known failures win over incomplete observation."""
    samples = report.get('samples', [])
    checks = report.get('checks', {})
    if (report.get('unexpectedExit') or report.get('oomKilled') or report.get('restartCount', 0)
            or report.get('logFlags', {}).get('OutOfMemoryError')
            or any(s.get('oom', 0) or s.get('oom_kill', 0) or s.get('max', 0) for s in samples)
            or any(value is False for value in checks.values())):
        return 'FAIL'
    if samples and max(s['peakBytes'] for s in samples) * 100 > LIMIT * 85:
        return 'FAIL'
    required = {'v1ToV10Migrations', 'runtimeNoAuthSelect', 'runtimeRestricted', 'health',
                'invalidSignature401', 'anonymous401', 'expired401', 'wrongAudience401',
                'identity200', 'profile200', 'organization201', 'organizationRead200',
                'persistedOrganization', 'effectiveLimits', 'nonRootAMD64', 'launchPolicy', 'idleHealth'}
    if not samples or report.get('idleSeconds', 0) < 60 or not required.issubset(checks):
        return 'UNVERIFIED'
    if 'oomKilled' not in report or 'unexpectedExit' not in report or 'restartCount' not in report:
        return 'UNVERIFIED'
    return 'PASS'


def cleanup(manifest):
    """Only recorded names with exact labels; never prune or remove an unowned object."""
    manifest = Path(manifest)
    if not manifest.exists():
        return {'completed': True, 'errors': [], 'noManifest': True}
    owner = json.loads(manifest.read_text())
    run = owner['run']
    if not re.fullmatch(r'[a-f0-9]{12}', run):
        raise RuntimeError('Invalid ownership marker')
    workspace = Path(owner['workspace'])
    base = 'projectflow-native-memory-' + run
    if (workspace.is_symlink() or workspace.parent.resolve() != Path(tempfile.gettempdir()).resolve()
            or not workspace.name.startswith('projectflow-native-memory-')):
        raise RuntimeError('Invalid owned workspace')
    if workspace.exists():
        if json.loads((workspace / 'owner.json').read_text()).get('run') != run:
            raise RuntimeError('Workspace ownership mismatch')
    errors = []
    for kind, names in [('container', [base + '-api', base + '-issuer', base + '-db']),
                        ('volume', [base + '-data']), ('network', [base])]:
        for name in names:
            field = '.Config.Labels' if kind == 'container' else '.Labels'
            try:
                # Distinguish absence from a Docker failure before allowing successful cleanup.
                listed = docker(kind, 'ls', *(['-a'] if kind == 'container' else []),
                                '--format', '{{.Name}}' if kind != 'container' else '{{.Names}}').splitlines()
                if name not in listed:
                    continue
                if docker(kind, 'inspect', name, '--format', '{{index ' + field + ' "' + LABEL + '"}}') != run:
                    raise RuntimeError('Resource ownership mismatch')
                docker(kind, 'rm', *(['-f', '-v'] if kind == 'container' else []), name)
            except RuntimeError:
                errors.append(kind)  # Fixed category, not a credential-bearing exception.
    # Do not erase credential files while a resource may still be using them.
    if not errors and workspace.exists():
        shutil.rmtree(workspace)
    result = {'completed': not errors and not workspace.exists(), 'errors': errors}
    owner['cleanup'] = result
    write_json(manifest, owner)
    return result
