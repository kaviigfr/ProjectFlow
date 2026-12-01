"""Fast policy/provenance/cleanup tests; never contacts Docker, GitHub or a database."""
import contextlib
import copy
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import native_memory_support as support


class GateTests(unittest.TestCase):
    def report(self, peak=300 * 1048576):
        checks = ['v1ToV10Migrations', 'runtimeNoAuthSelect', 'runtimeRestricted', 'health',
                  'invalidSignature401', 'anonymous401', 'expired401', 'wrongAudience401',
                  'identity200', 'profile200', 'organization201', 'organizationRead200',
                  'persistedOrganization', 'effectiveLimits', 'nonRootAMD64', 'launchPolicy', 'idleHealth']
        return {'checks': dict.fromkeys(checks, True), 'idleSeconds': 60,
                'samples': [{'peakBytes': peak, 'oom': 0, 'oom_kill': 0, 'max': 0}],
                'oomKilled': False, 'unexpectedExit': False, 'restartCount': 0}

    def test_gate_exact_boundary(self):
        boundary = support.LIMIT * 85 // 100
        self.assertEqual(support.memory_verdict(self.report(boundary)), 'PASS')
        self.assertEqual(support.memory_verdict(self.report(boundary + 1)), 'FAIL')

    def test_recorded_platform_examples(self):
        self.assertEqual(support.memory_verdict(self.report(324652032)), 'PASS')
        self.assertEqual(support.memory_verdict(self.report(527503360)), 'FAIL')

    def test_missing_samples_and_short_idle_cannot_pass(self):
        r = self.report(); r['samples'] = []
        self.assertEqual(support.memory_verdict(r), 'UNVERIFIED')
        r = self.report(); r['idleSeconds'] = 59.99
        self.assertEqual(support.memory_verdict(r), 'UNVERIFIED')

    def test_missing_required_checks_cannot_pass(self):
        r = self.report(); del r['checks']['invalidSignature401']
        self.assertEqual(support.memory_verdict(r), 'UNVERIFIED')
        r = self.report(); del r['oomKilled']
        self.assertEqual(support.memory_verdict(r), 'UNVERIFIED')

    def test_auth_failure_not_hidden_by_incomplete_observation(self):
        r = self.report(); r['idleSeconds'] = 0; r['checks']['invalidSignature401'] = False
        self.assertEqual(support.memory_verdict(r), 'FAIL')

    def test_early_oom_exit_and_restart_fail(self):
        for field in ['oomKilled', 'unexpectedExit', 'restartCount']:
            r = self.report(); r[field] = True; r['samples'] = []; r['idleSeconds'] = 0
            self.assertEqual(support.memory_verdict(r), 'FAIL')
        r = self.report(); r['samples'][0]['max'] = 1
        self.assertEqual(support.memory_verdict(r), 'FAIL')

    def test_native_guard_rejects_emulation_host(self):
        with patch.object(support.platform, 'system', return_value='Linux'), \
             patch.object(support.platform, 'machine', return_value='aarch64'), \
             patch.object(support, 'docker') as docker:
            with self.assertRaises(RuntimeError): support.native_platform()
            docker.assert_not_called()

    def test_subprocess_errors_do_not_echo_output_or_input(self):
        marker = 'synthetic-never-output'
        fake = subprocess.CompletedProcess([], 1, stdout=marker, stderr=marker)
        with patch.object(support.subprocess, 'run', return_value=fake):
            with self.assertRaises(RuntimeError) as error:
                support.command(['synthetic'], data=marker)
        self.assertNotIn(marker, str(error.exception))


class CleanupTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix='projectflow-native-memory-')
        self.workspace = Path(self.directory.name)
        self.manifest_dir = tempfile.TemporaryDirectory()
        self.manifest = Path(self.manifest_dir.name) / 'owner.json'
        self.run_id = '123456abcdef'; self.base = 'projectflow-native-memory-' + self.run_id
        (self.workspace / 'owner.json').write_text(json.dumps({'run': self.run_id}))
        support.write_json(self.manifest, {'run': self.run_id, 'workspace': str(self.workspace)})
        self.resources = {('container', self.base + '-api'): self.run_id,
                          ('container', 'developer-postgres'): 'unowned',
                          ('volume', self.base + '-data'): self.run_id,
                          ('network', self.base): self.run_id}
        self.removed = []

    def tearDown(self):
        self.directory.cleanup(); self.manifest_dir.cleanup()

    def docker(self, *args):
        kind, action = args[:2]
        if action == 'ls': return '\n'.join(name for k, name in self.resources if k == kind)
        if action == 'inspect': return self.resources[(kind, args[2])]
        if action == 'rm':
            name = args[-1]; self.removed.append((kind, name)); del self.resources[(kind, name)]
            return name
        raise AssertionError(args)

    def test_only_owned_resources_removed_and_cleanup_is_idempotent(self):
        with patch.object(support, 'docker', side_effect=self.docker):
            self.assertTrue(support.cleanup(self.manifest)['completed'])
            self.assertTrue(support.cleanup(self.manifest)['completed'])
        self.assertEqual(self.resources, {('container', 'developer-postgres'): 'unowned'})
        self.assertFalse(self.workspace.exists())

    def test_mismatched_label_retains_resource_and_private_workspace(self):
        self.resources[('container', self.base + '-api')] = 'different-owner'
        with patch.object(support, 'docker', side_effect=self.docker):
            result = support.cleanup(self.manifest)
        self.assertFalse(result['completed'])
        self.assertIn(('container', self.base + '-api'), self.resources)
        self.assertTrue(self.workspace.exists())

    def test_invalid_marker_or_workspace_refused(self):
        support.write_json(self.manifest, {'run': 'invalid', 'workspace': str(self.workspace)})
        with patch.object(support, 'docker') as docker:
            with self.assertRaises(RuntimeError): support.cleanup(self.manifest)
            docker.assert_not_called()
        self.assertTrue(self.workspace.exists())

    def test_missing_manifest_is_noop(self):
        self.manifest.unlink()
        with patch.object(support, 'docker') as docker:
            self.assertTrue(support.cleanup(self.manifest)['completed'])
            docker.assert_not_called()


class ProvenanceTests(unittest.TestCase):
    def test_source_run_rejects_outdated_or_untrusted_metadata(self):
        spec = importlib.util.spec_from_file_location('native_cli', Path(__file__).with_name('native-memory.py'))
        cli = importlib.util.module_from_spec(spec); spec.loader.exec_module(cli)
        good = {'conclusion': 'success', 'status': 'completed', 'head_sha': 'a' * 40,
                'path': '.github/workflows/security-ci.yml', 'event': 'push', 'head_branch': 'main'}
        with patch.dict(cli.os.environ, {'GITHUB_REPOSITORY': 'owner/repo', 'GITHUB_SHA': 'a' * 40}):
            with patch.object(cli, 'command', return_value=json.dumps(good)):
                cli.verify_ci('123')
            for field, value in [('conclusion', 'failure'), ('head_sha', 'b' * 40),
                                 ('event', 'pull_request'), ('path', 'other.yml')]:
                bad = dict(good); bad[field] = value
                with patch.object(cli, 'command', return_value=json.dumps(bad)):
                    with self.assertRaises(RuntimeError): cli.verify_ci('123')
            with patch.object(cli, 'command') as command:
                with self.assertRaises(RuntimeError): cli.verify_ci('123;echo unsafe')
                command.assert_not_called()

    def test_cli_failure_does_not_upload_or_print_marker(self):
        with tempfile.TemporaryDirectory() as d:
            marker = 'synthetic-private-marker'
            result = subprocess.run([sys.executable, str(Path(__file__).with_name('native-memory.py')),
                                     'verify-source', '--source-run-id', marker, '--output', d],
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn(marker, result.stdout + result.stderr)
            self.assertNotIn(marker, ''.join(p.read_text() for p in Path(d).glob('*.json')))

    def test_valid_jar_and_stale_duplicate_class(self):
        import zipfile
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); resources = root / 'backend/src/main/resources'
            resources.mkdir(parents=True)
            (root / 'backend/pom.xml').write_text('synthetic pom')
            for name in ['application.properties', 'application-free.properties']:
                (resources / name).write_text('synthetic properties')
            commit = root / 'backend.commit'; commit.write_text('a' * 40)
            jar = root / 'app.jar'
            with zipfile.ZipFile(jar, 'w') as z:
                z.writestr('META-INF/MANIFEST.MF', 'Main-Class: org.springframework.boot.loader.launch.JarLauncher\nStart-Class: com.projectflow.backend.BackendApplication\n')
                z.writestr('META-INF/maven/com.projectflow/backend/pom.xml', 'synthetic pom')
                z.writestr('BOOT-INF/classes/com/projectflow/backend/BackendApplication.class', 'synthetic class')
                for name in ['application.properties', 'application-free.properties']:
                    z.writestr('BOOT-INF/classes/' + name, 'synthetic properties')
            self.assertEqual(support.artifact(jar, commit, 'a' * 40, root)['commit'], 'a' * 40)
            with zipfile.ZipFile(jar, 'a') as z:
                z.writestr('BOOT-INF/classes/BackendApplication.class', 'stale duplicate')
            with self.assertRaisesRegex(RuntimeError, 'class inventory'):
                support.artifact(jar, commit, 'a' * 40, root)

    def test_artifact_commit_mismatch_fails_before_jar_read(self):
        with tempfile.TemporaryDirectory() as d:
            commit = Path(d) / 'backend.commit'; commit.write_text('b' * 40)
            with self.assertRaisesRegex(RuntimeError, 'commit mismatch'):
                support.artifact(Path(d) / 'missing.jar', commit, 'a' * 40, Path(d))


if __name__ == '__main__':
    unittest.main()
