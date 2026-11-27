#!/usr/bin/env python3
"""Opt-in, local-only Auth spike. Never uses an existing database or linked project."""
import argparse
import json
import os
from pathlib import Path
import secrets
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
import uuid

ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "scripts/e2e/auth-feasibility.mjs"
LABEL = "projectflow.auth-feasibility"
IMAGES = {"db": "postgres:17-alpine", "auth": "public.ecr.aws/supabase/gotrue:v2.197.0", "gateway": "public.ecr.aws/supabase/kong:2.8.1"}


class AuthStartupFailure(Exception):
    pass


class CleanupCheckComplete(Exception):
    pass


def group_has_live_processes(pid):
    # On Darwin, probing an already-exited group with killpg(0) may itself be
    # denied. Read process state first; do not mistake denied probes for a live
    # process. Actual signal permission errors for living groups still fail.
    result = subprocess.run(["ps", "-eo", "pgid=,stat="], capture_output=True,
                            text=True, check=True, timeout=10,
                            env={"PATH": os.defpath, "LANG": "C"})
    return any(len(fields) == 2 and fields[0] == str(pid) and not fields[1].startswith("Z")
               for fields in (line.split() for line in result.stdout.splitlines()))


def signal_group(pid, sig):
    # A process can exit between a liveness check and the signal. Missing groups
    # are already stopped; permission/other errors must still remain visible.
    try:
        os.killpg(pid, sig)
    except ProcessLookupError:
        pass
    except PermissionError:
        if group_has_live_processes(pid):
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true", help="Create and destroy ONLY new spike-owned local resources")
    parser.add_argument("--smoke", action="store_true", help="Run the four isolated Playwright scenarios instead of the feasibility browser probe")
    parser.add_argument("--core", action="store_true", help="Run only the three independent core workflow scenarios")
    parser.add_argument("--expanded", action="store_true", help="Run only the five isolated authorization/collaboration scenarios")
    scenario_names = {"05": "05 Organization switching and projects", "06": "06 Task assignment and updates", "07": "07 Sprint lifecycle", "08": "08 Membership and invitation permissions", "09": "09 Cross-organization project and task isolation", "10": "10 Comments and notification isolation", "11": "11 Sprint permissions and unfinished completion", "12": "12 Lost session denies protected reads and writes"}
    parser.add_argument("--scenario", choices=list(scenario_names), help="Target one core/expanded scenario for a focused regression rerun")
    parser.add_argument("--built-commit-file", type=Path, help="Reuse current-commit JAR classes in CI instead of compiling; requires matching Git SHA")
    parser.add_argument("--ownership-file", type=Path, help="Private non-secret ownership manifest for CI always-run cleanup")
    parser.add_argument("--check-failure-cleanup", action="store_true", help="Intentionally fail after the isolated browser and services start; runs no tests")
    parser.add_argument("--check-cleanup", action="store_true", help="Check normal integrated cleanup using discovery only; runs no business tests")
    parser.add_argument("--system-chrome", action="store_true", help="Explicitly use an existing local Chrome/Chromium instead of the Playwright browser download")
    parser.add_argument("--dependency-jar", type=Path, default=ROOT / "backend/target/backend-0.0.1-SNAPSHOT.jar", help="Existing trusted backend artifact; only its matching-POM libraries are reused")
    parser.add_argument("--frontend-modules", type=Path, default=ROOT / "frontend/node_modules", help="Existing local dependency directory; no packages are installed by this runner")
    options = parser.parse_args()
    if sum([options.smoke, options.core, options.expanded]) > 1:
        parser.error("select one E2E suite")
    if options.scenario and not ((options.core and options.scenario in ["05", "06", "07"]) or (options.expanded and options.scenario in ["08", "09", "10", "11", "12"])):
        parser.error("scenario must belong to the selected non-smoke suite; smoke always runs exactly four")
    if options.system_chrome and os.environ.get("CI"):
        parser.error("system Chrome is forbidden in CI")
    is_playwright = options.smoke or options.core or options.expanded
    if (options.check_failure_cleanup or options.check_cleanup) and not is_playwright:
        parser.error("cleanup checks require an isolated Playwright fixture")
    if options.check_failure_cleanup and options.check_cleanup:
        parser.error("select either normal or controlled-failure cleanup")
    suite = "expanded" if options.expanded else "core" if options.core else "smoke"
    if not options.run:
        parser.error("explicit --run required")
    run_id = secrets.token_hex(6)
    started = time.monotonic()
    directory = Path(tempfile.mkdtemp(prefix="projectflow-auth-spike-"))
    directory.chmod(0o700)
    report_path = Path(tempfile.gettempdir()) / ("projectflow-auth-spike-result-" + run_id + ".json")
    report = {"runId": run_id, "checks": {}, "cleanupErrors": []}
    containers, processes, network, edge_network, volume = [], [], None, None, None
    stage = "preflight"
    # No inherited datasource, Supabase, Spring, Node options or telemetry configuration.
    env = {k: os.environ[k] for k in ["PATH", "HOME", "JAVA_HOME", "TMPDIR", "LANG", "LC_ALL"] if k in os.environ}
    env.update(NEXT_TELEMETRY_DISABLED="1")
    logs = []

    def interrupted(signum, frame):
        # Convert normal operator/CI cancellation into the same cleanup path.
        # Repeated cancellation must not interrupt secret/resource erasure.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        raise RuntimeError("Owned run interrupted")

    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)

    (directory / "owner.json").write_text(json.dumps({"runId": run_id}))
    (directory / "owner.json").chmod(0o600)

    def ownership(completed=False):
        if options.ownership_file:
            value = {"runId": run_id, "directory": str(directory), "completed": completed}
            path = options.ownership_file
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(value))
            temporary.chmod(0o600)
            os.replace(temporary, path)

    if options.ownership_file:
        if options.ownership_file.exists():
            shutil.rmtree(directory)
            parser.error("ownership manifest already exists; refusing to overwrite")
        ownership()

    def save(name, value):
        path = directory / name
        path.write_text(value)
        path.chmod(0o600)
        return path

    def execute(args, *, data=None, child_env=None, cwd=None, timeout=30):
        p = subprocess.run(args, input=data, capture_output=True, text=True, env=child_env or env, cwd=cwd, timeout=timeout)
        if p.returncode:
            save("failure-" + secrets.token_hex(3) + ".log", p.stdout + p.stderr)
            raise RuntimeError("Subprocess failed")
        return p.stdout.strip()

    def port():
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            value = s.getsockname()[1]
        if value == 55432:
            return port()
        return value

    def poll(check, seconds=60):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            try:
                value = check()
                if value:
                    return value
            except (OSError, RuntimeError, ValueError, urllib.error.URLError):
                pass
            time.sleep(0.2)
        raise RuntimeError("Readiness deadline")

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    http = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)

    def request(url, method="GET", body=None, headers=None):
        if not url.startswith(("http://127.0.0.1:", "http://localhost:")):
            raise RuntimeError("Non-loopback HTTP rejected")
        raw = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=raw, method=method, headers={"Content-Type": "application/json", **(headers or {})})
        try:
            response = http.open(req, timeout=3)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            payload = response.read()
            try:
                data = json.loads(payload) if payload else None
            except ValueError:
                data = None  # HTML readiness responses are not API JSON.
            return response.status, data

    def sql(text, username="spike_bootstrap", scalar=False):
        args = ["docker", "exec", "-i", names["db"], "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", username, "-d", database]
        if scalar:
            args += ["-At"]
        return execute(args, data=text)

    def launch(args, child_env, cwd, log_name):
        path = save(log_name, "")
        log = path.open("w")
        logs.append(log)
        process = subprocess.Popen(args, env={**child_env, "PROJECTFLOW_E2E_RUN_ID": run_id}, cwd=cwd, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        processes.append(process)
        return process

    def group_alive(pid):
        return group_has_live_processes(pid)

    def docker_run(kind, environment, extra=()):
        env_file = save(kind + ".env", "\n".join(k + "=" + v for k, v in environment.items()) + "\n")
        name = names[kind]
        # Register before creation: cleanup also handles partial start failures.
        containers.append(name)
        execute(["docker", "run", "-d", "--pull=never", "--name", name, "--label", LABEL + "=" + run_id,
                 "--network", network if kind == "auth" else edge_network, "--env-file", str(env_file), *extra, image_ids[kind]])
        if kind != "auth":
            execute(["docker", "network", "connect", network, name])

    def prepare_application():
        if is_playwright:
            lock = json.loads((ROOT / "frontend/package-lock.json").read_text())["packages"]
            for package in ["next", "react", "react-dom", "@playwright/test"]:
                installed = json.loads((options.frontend_modules / package / "package.json").read_text())["version"]
                if installed != lock["node_modules/" + package]["version"]:
                    raise RuntimeError("Install locked frontend dependencies before smoke execution")
            report["playwrightVersion"] = lock["node_modules/@playwright/test"]["version"]
            report["checks"]["lockedFrontendDependencies"] = True
        # Only tracked application sources, never a local environment file or existing target.
        for filename in execute(["git", "ls-files", "backend", "frontend"], cwd=ROOT).splitlines():
            source = ROOT / filename
            if source.is_file() and not source.name.startswith(".env"):
                destination = directory / "repo" / filename
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)
        frontend = directory / "repo/frontend"
        if is_playwright:
            # Smoke files may be untracked during review. Explicitly copy only
            # this configuration and test tree, never environment/auth state.
            for source in [ROOT / "frontend/playwright.config.ts", *(ROOT / "frontend/e2e").rglob("*.ts"), ROOT / "frontend/e2e/browser.mjs"]:
                destination = frontend / source.relative_to(ROOT / "frontend")
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)
        (frontend / "node_modules").symlink_to(options.frontend_modules.resolve(), target_is_directory=True)
        backend = directory / "repo/backend"
        libraries = directory / "libraries"
        libraries.mkdir(mode=0o700)
        reuse_build = options.built_commit_file is not None
        if reuse_build:
            if options.built_commit_file.read_text().strip() != execute(["git", "rev-parse", "HEAD"], cwd=ROOT):
                raise RuntimeError("Backend artifact commit mismatch")
            execute(["git", "diff", "--exit-code", "HEAD", "--", "backend"], cwd=ROOT)
        # Reuse libraries from the existing Phase 13 artifact, not an old app
        # binary. Compile current sources below; never package or run Maven tests.
        with zipfile.ZipFile(options.dependency_jar) as archive:
            if archive.read("META-INF/maven/com.projectflow/backend/pom.xml") != (ROOT / "backend/pom.xml").read_bytes():
                raise RuntimeError("Dependency artifact does not match current POM")
            for name in archive.namelist():
                if reuse_build and name.startswith("BOOT-INF/classes/") and not name.endswith("/"):
                    relative = Path(name.removeprefix("BOOT-INF/classes/"))
                    if relative.is_absolute() or ".." in relative.parts:
                        raise RuntimeError("Unsafe application archive path")
                    destination = backend / "target/classes" / relative
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    destination.write_bytes(archive.read(name))
                if name.startswith("BOOT-INF/lib/") and name.endswith(".jar"):
                    filename = name.removeprefix("BOOT-INF/lib/")
                    if "/" in filename or ".." in filename:
                        raise RuntimeError("Unsafe dependency archive path")
                    destination = libraries / filename
                    destination.write_bytes(archive.read(name))
                    destination.chmod(0o600)
        if not reuse_build:
            path_log = save("compile.log", "")
            with path_log.open("w") as output:
                p = subprocess.run(["./mvnw", "-o", "-q", "-DskipTests", "compile"], cwd=backend, env=env, stdout=output, stderr=subprocess.STDOUT, timeout=180)
                if p.returncode:
                    raise RuntimeError("Targeted offline compile failed")
        report["checks"]["currentCommitBuildReused"] = reuse_build
        cp = str(backend / "target/classes") + os.pathsep + str(libraries / "*")
        return frontend, backend, cp

    try:
        baseline = set(execute(["docker", "ps", "-q", "--no-trunc"]).splitlines())
        report["nodeVersion"] = execute(["node", "--version"])
        image_ids = {k: execute(["docker", "image", "inspect", v, "--format", "{{.Id}}"] ) for k, v in IMAGES.items()}
        stage = "targeted-application-compile"
        frontend, backend, cp = prepare_application()
        names = {k: "projectflow-auth-spike-" + run_id + "-" + k for k in IMAGES}
        database = "spike_" + run_id
        network = "projectflow-auth-spike-" + run_id
        edge_network = network + "-loopback"
        volume = network + "-data"
        auth_port, backend_port, frontend_port = port(), port(), port()
        if len({auth_port, backend_port, frontend_port}) != 3:
            raise RuntimeError("Port collision")
        gateway = "http://127.0.0.1:" + str(auth_port)
        issuer = gateway + "/auth/v1"
        site = "http://127.0.0.1:" + str(frontend_port)
        passwords = {k: secrets.token_urlsafe(32) for k in ["bootstrap", "auth", "migration", "runtime"]}
        key_config = save("key-config.json", json.dumps({"issuer": issuer, "keyFile": str(directory / "keys.json")}))
        execute(["node", str(HELPER), "keys", str(key_config)])
        keys = json.loads((directory / "keys.json").read_text())
        stage = "owned-database"
        execute(["docker", "network", "create", "--internal", "--label", LABEL + "=" + run_id, network])
        execute(["docker", "network", "create", "--label", LABEL + "=" + run_id, edge_network])
        execute(["docker", "volume", "create", "--label", LABEL + "=" + run_id, volume])
        docker_run("db", {"POSTGRES_USER": "spike_bootstrap", "POSTGRES_PASSWORD": passwords["bootstrap"], "POSTGRES_DB": database},
                   ["-p", "127.0.0.1::5432", "--mount", "type=volume,src=" + volume + ",dst=/var/lib/postgresql/data"])
        stage = "owned-database-port-binding"
        bindings = poll(lambda: json.loads(execute(["docker", "inspect", names["db"], "--format", '{{json (index .NetworkSettings.Ports "5432/tcp")}}'])))
        binding = bindings[0]
        db_port = int(binding["HostPort"])
        if binding["HostIp"] != "127.0.0.1" or db_port == 55432:
            raise RuntimeError("Unowned datasource binding rejected")
        stage = "owned-database-tcp-readiness"
        # The entrypoint's temporary initialization server accepts Unix sockets
        # before the requested database exists; wait for its final TCP server.
        poll(lambda: execute(["docker", "exec", names["db"], "pg_isready", "-h", "127.0.0.1", "-U", "spike_bootstrap", "-d", database]))
        stage = "owned-database-role-bootstrap"
        sql("REVOKE CREATE ON SCHEMA public FROM PUBLIC; REVOKE CREATE,TEMPORARY ON DATABASE " + database + " FROM PUBLIC;\n" +
            "CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";\n" +
            # Required by GoTrue's 20240612123726 RLS/grants migration. This is
            # not a login, superuser or membership of the application runtime.
            "CREATE ROLE postgres NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;\n" +
            "\n".join("CREATE ROLE spike_" + role + " LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '" + passwords[role] + "';" for role in ["auth", "migration", "runtime"]) +
            "CREATE SCHEMA auth AUTHORIZATION spike_auth; CREATE SCHEMA projectflow AUTHORIZATION spike_migration;\n")
        stage = "real-local-auth"
        docker_run("auth", {"GOTRUE_API_HOST": "0.0.0.0", "GOTRUE_API_PORT": "9999", "API_EXTERNAL_URL": issuer,
            "GOTRUE_SITE_URL": site, "GOTRUE_URI_ALLOW_LIST": site + "/auth/callback", "GOTRUE_DB_DRIVER": "postgres",
            "GOTRUE_DB_DATABASE_URL": "postgres://spike_auth:" + passwords["auth"] + "@" + names["db"] + ":5432/" + database + "?search_path=auth,public",
            "GOTRUE_JWT_SECRET": secrets.token_urlsafe(40), "GOTRUE_JWT_KEYS": json.dumps(keys["keys"]), "GOTRUE_JWT_VALID_METHODS": "ES256",
            "GOTRUE_JWT_ISSUER": issuer, "GOTRUE_JWT_AUD": "authenticated", "GOTRUE_JWT_ADMIN_ROLES": "service_role",
            "GOTRUE_JWT_DEFAULT_GROUP_NAME": "authenticated", "GOTRUE_JWT_EXP": "3600", "GOTRUE_EXTERNAL_EMAIL_ENABLED": "true",
            "GOTRUE_MAILER_AUTOCONFIRM": "false", "GOTRUE_DISABLE_SIGNUP": "false", "GOTRUE_LOG_LEVEL": "error"})
        kong = {"_format_version": "2.1", "consumers": [
            {"username": "anon", "keyauth_credentials": [{"key": keys["anon"]}]},
            {"username": "service_role", "keyauth_credentials": [{"key": keys["admin"]}]}], "services": [
            {"name": "auth-jwks", "url": "http://" + names["auth"] + ":9999/.well-known/jwks.json", "routes": [{"name": "jwks", "paths": ["/auth/v1/.well-known/jwks.json"], "strip_path": True}]},
            {"name": "auth", "url": "http://" + names["auth"] + ":9999/", "routes": [{"name": "auth", "paths": ["/auth/v1/"], "strip_path": True}], "plugins": [{"name": "key-auth", "config": {"key_names": ["apikey"], "hide_credentials": True}}]}]}
        kong_file = save("kong.json", json.dumps(kong))
        # The private parent directory remains 0700. Only the mounted file is
        # readable by the gateway's unprivileged container user.
        kong_file.chmod(0o644)
        docker_run("gateway", {"KONG_DATABASE": "off", "KONG_DECLARATIVE_CONFIG": "/spike/kong.json", "KONG_PROXY_LISTEN": "0.0.0.0:8000",
            "KONG_ADMIN_LISTEN": "off", "KONG_ANONYMOUS_REPORTS": "off", "KONG_PROXY_ACCESS_LOG": "off", "KONG_PROXY_ERROR_LOG": "/dev/null"},
            ["-p", "127.0.0.1:" + str(auth_port) + ":8000", "--mount", "type=bind,src=" + str(kong_file) + ",dst=/spike/kong.json,readonly"])
        def ready_jwks():
            state = execute(["docker", "inspect", names["auth"], "--format", "{{.State.Status}}"])
            if state == "exited":
                raise AuthStartupFailure()
            status, data = request(issuer + "/.well-known/jwks.json")
            report["jwksLastHttp"] = status
            # Kong can return a non-empty JSON 503 while Auth is migrating.
            # An error body is not successful discovery.
            return data if status == 200 and data.get("keys") else None
        jwks = poll(ready_jwks)
        if not jwks.get("keys") or any(k.get("alg") != "ES256" or "d" in k for k in jwks["keys"]):
            raise RuntimeError("ES256 public discovery required")
        email = "spike-" + run_id + "@example.test"
        password = secrets.token_urlsafe(28)
        status, user = request(issuer + "/admin/users", "POST", {"email": email, "password": password, "email_confirm": True}, {"apikey": keys["admin"], "Authorization": "Bearer " + keys["admin"]})
        if status not in [200, 201] or not user.get("id"):
            raise RuntimeError("Local confirmed account creation failed")
        user_id = user["id"]
        status, session = request(issuer + "/token?grant_type=password", "POST", {"email": email, "password": password}, {"apikey": keys["anon"]})
        if status != 200:
            raise RuntimeError("Local Auth password exchange failed")
        verify_file = save("verify.json", json.dumps({"token": session["access_token"], "issuer": issuer, "userId": user_id, "jwks": jwks}))
        report["checks"].update(json.loads(execute(["node", str(HELPER), "verify", str(verify_file)])))
        status, auth_identity = request(issuer + "/user", headers={"apikey": keys["anon"], "Authorization": "Bearer " + session["access_token"]})
        if status != 200 or auth_identity.get("id") != user_id:
            raise RuntimeError("Real Auth get-user verification failed")
        report["checks"]["realAuthGetUser"] = True
        if sql("SELECT count(*) FROM auth.users WHERE id='" + user_id + "'::uuid AND email_confirmed_at IS NOT NULL;", scalar=True) != "1":
            raise RuntimeError("Auth database identity mismatch")
        report["checks"]["realAuthUserInOwnedDatabase"] = True
        stage = "application-migrations"
        sql("GRANT USAGE ON SCHEMA auth TO spike_migration,spike_runtime; GRANT REFERENCES(id) ON auth.users TO spike_migration; GRANT SELECT(id,email,email_confirmed_at) ON auth.users TO spike_runtime;")
        jdbc = "jdbc:postgresql://127.0.0.1:" + str(db_port) + "/" + database
        migrate = save("Migrate.java", 'import org.flywaydb.core.Flyway; class Migrate { public static void main(String[] args) { Flyway.configure().dataSource(System.getenv("DB_URL"),System.getenv("DB_USERNAME"),System.getenv("DB_PASSWORD")).schemas("projectflow").createSchemas(false).load().migrate(); }}')
        migration_env = {**env, "DB_URL": jdbc, "DB_USERNAME": "spike_migration", "DB_PASSWORD": passwords["migration"]}
        execute(["java", "--class-path", cp, str(migrate)], child_env=migration_env, timeout=60)
        sql("GRANT USAGE ON SCHEMA projectflow TO spike_runtime; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA projectflow TO spike_runtime; REVOKE ALL ON projectflow.flyway_schema_history FROM spike_runtime;")
        inventory = sql(
            "SELECT string_agg(version || ':' || success::text, ',' ORDER BY installed_rank) "
            "FROM projectflow.flyway_schema_history WHERE version IS NOT NULL;", scalar=True)
        if inventory != ",".join(f"{version}:true" for version in range(1, 11)):
            raise RuntimeError("Migration inventory mismatch")
        if sql("SELECT current_user='spike_runtime' AND NOT has_schema_privilege(current_user,'projectflow','CREATE') AND NOT has_schema_privilege(current_user,'public','CREATE') AND NOT pg_has_role(current_user,'spike_migration','MEMBER') AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls) FROM pg_roles WHERE rolname=current_user;", "spike_runtime", True) != "t":
            raise RuntimeError("Restricted runtime guard failed")
        stage = "spring-runtime"
        runtime_env = {**env, "DB_URL": jdbc, "DB_USERNAME": "spike_runtime", "DB_PASSWORD": passwords["runtime"], "SPRING_FLYWAY_ENABLED": "false",
            "SERVER_ADDRESS": "127.0.0.1", "SERVER_PORT": str(backend_port), "SUPABASE_JWT_ISSUER": issuer,
            "SUPABASE_JWKS_URI": issuer + "/.well-known/jwks.json", "SUPABASE_JWT_AUDIENCE": "authenticated", "SUPABASE_JWT_ALGORITHM": "ES256",
            "INVITATION_DELIVERY_MODE": "disabled", "INVITATION_OUTBOX_WORKER_ENABLED": "false", "SPRING_DEVTOOLS_RESTART_ENABLED": "false", "SPRING_DEVTOOLS_LIVERELOAD_ENABLED": "false"}
        launch(["java", "-Dspring.devtools.restart.enabled=false", "--class-path", cp, "com.projectflow.backend.BackendApplication"], runtime_env, backend, "spring.log")
        backend_origin = "http://127.0.0.1:" + str(backend_port)
        poll(lambda: request(backend_origin + "/actuator/health")[0] == 200)
        if request(backend_origin + "/api/v1/users/me")[0] != 401:
            raise RuntimeError("Anonymous Spring access must fail")
        status, identity = request(backend_origin + "/api/v1/users/me", headers={"Authorization": "Bearer " + session["access_token"]})
        if status != 200 or identity.get("id") != user_id:
            raise RuntimeError("Spring did not validate real local identity")
        report["checks"].update(springRealTokenIdentity=True, springAnonymousDenied=True, restrictedRuntime=True, v1ToV10Migrations=True)
        stage = "next-real-browser"
        next_env = {**env, "NEXT_PUBLIC_SITE_URL": site, "NEXT_PUBLIC_API_URL": backend_origin, "NEXT_PUBLIC_SUPABASE_URL": gateway, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": keys["anon"]}
        launch(["node", str(frontend / "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", str(frontend_port)], next_env, frontend, "next.log")
        poll(lambda: request(site + "/login")[0] == 200, 90)
        if is_playwright:
            stage = "playwright-" + suite
            accounts = {}
            scenarios = (["08", "09", "10", "11", "12"] if options.expanded else ["05", "06", "07"] if options.core else ["02", "03", "04"])
            account_keys = [key for scenario in scenarios for key in ([scenario, scenario + "-member", scenario + "-outsider"] if options.expanded else [scenario])]
            for scenario in account_keys:
                account = {"email": "smoke-" + scenario + "-" + run_id + "@example.test", "password": secrets.token_urlsafe(28)}
                status, created = request(issuer + "/admin/users", "POST", {**account, "email_confirm": True}, {"apikey": keys["admin"], "Authorization": "Bearer " + keys["admin"]})
                if status not in [200, 201] or not created.get("id"):
                    raise RuntimeError("Synthetic smoke account creation failed")
                account["userId"] = str(uuid.UUID(created["id"]))
                accounts[scenario] = account
            expanded_fixtures = {}
            if options.expanded:
                # Preconditions only, in this run's labeled disposable database.
                # No Auth RLS changes, invitation bypass endpoint or runtime grants.
                for scenario in scenarios:
                    org, foreign_org = str(uuid.uuid4()), str(uuid.uuid4())
                    owner, member, outsider = [accounts[key] for key in [scenario, scenario + "-member", scenario + "-outsider"]]
                    for role, account in [("Owner", owner), ("Member", member), ("Outsider", outsider)]:
                        sql("INSERT INTO projectflow.app_users(id,full_name) VALUES ('" + account["userId"] + "','Expanded " + scenario + " " + role + "');")
                    sql("INSERT INTO projectflow.organizations(id,name,slug,created_by) VALUES ('" + org + "','Expanded " + scenario + " A','expanded-" + scenario + "-a','" + owner["userId"] + "'),('" + foreign_org + "','Expanded " + scenario + " B','expanded-" + scenario + "-b','" + outsider["userId"] + "');" +
                        "INSERT INTO projectflow.organization_memberships(organization_id,user_id,role) VALUES ('" + org + "','" + owner["userId"] + "','OWNER'),('" + org + "','" + member["userId"] + "','MEMBER'),('" + foreign_org + "','" + outsider["userId"] + "','OWNER');")
                    expanded_fixtures[scenario] = {"organizationId": org, "foreignOrganizationId": foreign_org, "owner": owner, "member": member, "outsider": outsider}
                report["checks"]["expandedPreconditionsOwnedDatabaseOnly"] = True
            executable = None
            if options.system_chrome:
                executable = next((p for p in ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"] if Path(p).is_file()), None)
                if not executable:
                    raise RuntimeError("Requested system Chrome is unavailable")
            browser_launch = save("browser-launch.json", json.dumps({"runId": run_id, "directory": str(directory), "executablePath": executable}))
            report["browserSource"] = "existing-system-chrome" if executable else "playwright-pinned-chromium"
            launch(["node", str(frontend / "e2e/browser.mjs"), str(browser_launch)], {**env, "TMPDIR": str(directory), "PLAYWRIGHT_BROWSERS_PATH": str(ROOT / "frontend/.cache/ms-playwright")}, frontend, "browser-server.log")
            endpoint_file = directory / "browser-endpoint.json"
            poll(lambda: endpoint_file.is_file(), 30)
            endpoint = json.loads(endpoint_file.read_text())["endpoint"]
            manifest = save("smoke.json", json.dumps({"runId": run_id, "suite": suite, "site": site, "backendOrigin": backend_origin, "browserEndpoint": endpoint, "accounts": accounts, "expandedFixtures": expanded_fixtures, "outputDir": str(directory / "playwright-output")}))
            smoke_env = {**env, "PROJECTFLOW_E2E_CONFIG": str(manifest), "PROJECTFLOW_E2E_RESULT": str(directory / "smoke-result.json")}
            test_command = ["node", str(frontend / "node_modules/@playwright/test/cli.js"), "test"]
            if options.check_cleanup or options.check_failure_cleanup:
                test_command.append("--list")
            if options.scenario:
                test_command += ["--grep", scenario_names[options.scenario]]
            tests = launch(test_command, smoke_env, frontend, "smoke.log")
            if tests.wait(timeout=480) != 0:
                raise RuntimeError("Playwright smoke scenarios failed")
            if options.check_cleanup or options.check_failure_cleanup:
                report["checks"]["cleanupDiscoveryOnly"] = True
                if options.check_failure_cleanup:
                    report["checks"]["controlledFailureInjected"] = True
                    raise RuntimeError("Controlled cleanup verification failure")
                raise CleanupCheckComplete()
            report[suite] = json.loads((directory / "smoke-result.json").read_text())
            expected = 1 if options.scenario else 5 if options.expanded else 3 if options.core else 4
            if report[suite]["status"] != "passed" or len(report[suite]["tests"]) != expected or any(t["status"] != "passed" for t in report[suite]["tests"]):
                raise RuntimeError("Successful execution of the selected suite required")
            if options.expanded:
                if sql("SELECT count(*) FROM projectflow.app_users a JOIN auth.users u ON u.id=a.id WHERE u.email LIKE 'smoke-%-" + run_id + "@example.test';", scalar=True) != "15":
                    raise RuntimeError("Expanded fixture Auth/profile identity mismatch")
                report["checks"]["expandedProfilesPersistedWithAuthForeignKey"] = True
            else:
                if sql("SELECT count(*) FROM projectflow.app_users a JOIN auth.users u ON u.id=a.id WHERE u.email LIKE 'smoke-%-" + run_id + "@example.test';", scalar=True) != str(1 if options.scenario else 3 if options.core else 2):
                    raise RuntimeError("Smoke profile foreign-key persistence mismatch")
                report["checks"]["smokeProfilesPersistedWithAuthForeignKey"] = True
                if sql("SELECT count(*) FROM projectflow.organization_memberships m JOIN auth.users u ON u.id=m.user_id WHERE u.email LIKE 'smoke-%-" + run_id + "@example.test' AND m.role='OWNER';", scalar=True) != str((2 if options.scenario == "05" else 1) if options.scenario else 4 if options.core else 2):
                    raise RuntimeError("Persisted OWNER membership mismatch")
                if sql("SELECT count(*) FROM projectflow.tasks t JOIN auth.users u ON u.id=t.created_by WHERE u.email='smoke-" + ("07" if options.core else "04") + "-" + run_id + "@example.test' AND t.status='DONE';", scalar=True) != ("0" if options.scenario in ["05", "06"] else "1"):
                    raise RuntimeError("Persisted completed task mismatch")
                report["checks"]["ownerMembershipsPersisted"] = True
                if not options.scenario or options.scenario == "07":
                    report["checks"]["completedTaskPersisted"] = True
        else:
            chrome = next((p for p in ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"] if Path(p).is_file()), None)
            if not chrome:
                raise RuntimeError("No existing local browser; UI unverified")
            browser_config = save("browser.json", json.dumps({"runId": run_id, "directory": str(directory), "chrome": chrome, "site": site, "email": email, "password": password, "userId": user_id}))
            report["checks"].update(json.loads(execute(["node", str(HELPER), "browser", str(browser_config)], timeout=180)))
            if sql("SELECT count(*) FROM projectflow.app_users a JOIN auth.users u ON u.id=a.id WHERE a.id='" + user_id + "'::uuid;", scalar=True) != "1":
                raise RuntimeError("UI profile did not persist against real Auth FK")
            report["checks"]["profilePersistedWithAuthForeignKey"] = True
        report["checks"].update(onlyOwnedDatasource=True, isolatedInternalNetwork=True)
        report["localDependencies"] = {n: json.loads((options.frontend_modules / n / "package.json").read_text())["version"] for n in ["next", "react", "react-dom"]}
        report["images"] = IMAGES
        report["verdict"] = "PASS"
    except CleanupCheckComplete:
        report["verdict"] = "PASS"
    except Exception as error:
        report.update(verdict="BLOCKED", failedStage=stage, errorType=type(error).__name__)
        if type(error) is RuntimeError:
            report["failureReason"] = str(error)  # All runner RuntimeErrors use fixed messages.
        if is_playwright and not (options.check_cleanup or options.check_failure_cleanup) and (directory / "smoke-result.json").exists():
            report[suite] = json.loads((directory / "smoke-result.json").read_text())
        # Fixed diagnostic categories only; never publish raw service/process logs.
        diagnostics = "\n".join(p.read_text(errors="replace") for p in directory.glob("*.log"))
        for name in containers:
            owner = subprocess.run(["docker", "inspect", name, "--format", '{{index .Config.Labels "' + LABEL + '"}}'], capture_output=True, text=True, env=env)
            if owner.returncode == 0 and owner.stdout.strip() == run_id:
                p = subprocess.run(["docker", "logs", "--tail", "40", name], capture_output=True, text=True, env=env)
                diagnostics += p.stdout + p.stderr
        patterns = {"permissionDenied": "permission denied", "databaseConnectionFailed": "failed to connect",
                    "missingRelation": "does not exist", "offlineDependencyMissing": "has not been downloaded",
                    "keyConfigurationError": "signing key", "gatewayConfigurationError": "declarative",
                    "browserDeadline": "readiness deadline", "moduleMissing": "cannot find module"}
        report["diagnosticCategories"] = [name for name, pattern in patterns.items() if pattern in diagnostics.lower()]
        report["sqlStates"] = sorted(set(re.findall(r'SQLSTATE ([A-Z0-9]{5})', diagnostics)))
        checkpoints = re.findall(r'"browserFailureStage":\s*"([a-z-]+)"', diagnostics)
        if checkpoints:
            report["browserFailureStage"] = checkpoints[-1]
        for line in diagnostics.splitlines():
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if isinstance(event.get("browserFlags"), dict):
                report["browserFlags"] = {k: v for k, v in event["browserFlags"].items() if type(v) is bool}
        next_log = directory / "next.log"
        if next_log.exists():
            text = next_log.read_text(errors="replace")
            report["nextLoginPostStatuses"] = re.findall(r'POST /login (\d{3})', text)
            report["nextAuthFailureStatuses"] = re.findall(r'status: (\d{3})', text)
            # Only framework exception headlines, scrubbed below with all known
            # generated values; never attach a request/body/header dump.
            headlines = []
            for line in text.splitlines():
                clean = re.sub(r'\x1b\[[0-9;]*m', '', line)
                if re.search(r'(?:Error|TypeError|ReferenceError):', clean):
                    headlines.append(clean)
            report["frameworkErrorCount"] = len(headlines)
        # Only fatal titles, with known generated values and identifiers removed.
        redactions = list(locals().get("passwords", {}).values()) + [locals().get("email", ""), locals().get("password", ""), locals().get("user_id", "")]
        for account in locals().get("accounts", {}).values():
            redactions.extend(account.values())
        for value in locals().get("keys", {}).values():
            if isinstance(value, str):
                redactions.append(value)
            elif isinstance(value, list):
                for key in value:
                    redactions.extend(v for v in key.values() if isinstance(v, str))
        fatal_titles = []
        for line in diagnostics.splitlines():
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if str(entry.get("level", "")).lower() != "fatal":
                continue
            title = str(entry.get("msg", "")) + " " + str(entry.get("error", ""))
            for value in sorted(redactions, key=len, reverse=True):
                if len(value) > 5:
                    title = title.replace(value, "[redacted]")
            title = re.sub(r'[A-Za-z][A-Za-z0-9+.-]*://\S+', '[endpoint]', title)
            title = re.sub(r'"[^"]*"|\x27[^\x27]*\x27', '[quoted value]', title)
            title = re.sub(r'spike_[A-Za-z0-9_]+|[A-Za-z0-9_-]{24,}', '[opaque value]', title)
            fatal_titles.append(title[:700])
        report["sanitizedFatalTitles"] = fatal_titles
        scrubbed = []
        for title in locals().get("headlines", [])[:3]:
            for value in sorted(redactions, key=len, reverse=True):
                if len(value) > 5:
                    title = title.replace(value, "[redacted]")
            title = re.sub(r'[A-Za-z][A-Za-z0-9+.-]*://\S+', '[endpoint]', title)
            title = re.sub(r'"[^"]*"|\x27[^\x27]*\x27', '[quoted value]', title)
            title = re.sub(r'[A-Za-z0-9_-]{24,}', '[opaque value]', title)
            scrubbed.append(title[:300])
        if not is_playwright:
            report["sanitizedFrameworkErrors"] = scrubbed
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        if is_playwright:
            # Export only masked synthetic screenshots, never raw test output,
            # error-context snapshots, traces, network recordings or auth state.
            try:
                screenshots = list((directory / "playwright-output").rglob("failure.png"))
                if screenshots:
                    artifact_dir = ROOT / "frontend/test-results" / run_id
                    artifact_dir.mkdir(parents=True, exist_ok=False, mode=0o700)
                    for index, source in enumerate(screenshots, 1):
                        target = artifact_dir / ("failure-" + str(index) + ".png")
                        shutil.copyfile(source, target)
                        target.chmod(0o600)
                    report["maskedFailureScreenshots"] = len(screenshots)
            except OSError:
                report["cleanupErrors"].append("masked-artifact-export")
        # subprocess.run's outer timeout can kill the Node driver before its
        # finally runs. Its private registry fences detached Chrome cleanup.
        registry = directory / "browser-process.json"
        if registry.exists():
            try:
                owned = json.loads(registry.read_text())
                if owned.get("runId") != run_id or not isinstance(owned.get("pid"), int):
                    raise RuntimeError("Browser ownership mismatch")
                pid = owned["pid"]
                try:
                    signal_group(pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    if not group_alive(pid):
                        break
                    time.sleep(0.1)
                else:
                    signal_group(pid, signal.SIGKILL)
                    deadline = time.monotonic() + 5
                    while time.monotonic() < deadline:
                        if not group_alive(pid):
                            break
                        time.sleep(0.1)
                    else:
                        raise RuntimeError("Owned browser group remained")
            except Exception:
                report["cleanupErrors"].append("owned-browser-shutdown")
        for process in reversed(processes):
            try:
                if not group_alive(process.pid):
                    process.wait(timeout=1)
                    continue
                signal_group(process.pid, signal.SIGTERM)
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    process.poll()  # Reap the group leader before probing its group.
                    if not group_alive(process.pid):
                        break
                    time.sleep(0.1)
                else:
                    signal_group(process.pid, signal.SIGKILL)
                process.wait(timeout=5)
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    if not group_alive(process.pid):
                        break
                    time.sleep(0.1)
                else:
                    raise RuntimeError("Owned process group remained")
            except Exception as cleanup_error:
                report["cleanupErrors"].append("owned-process-shutdown")
                report.setdefault("processCleanupFailureTypes", []).append(type(cleanup_error).__name__)
        for handle in logs:
            handle.close()
        for name in reversed(containers):
            try:
                probe = subprocess.run(["docker", "inspect", name, "--format", '{{index .Config.Labels "' + LABEL + '"}}'], capture_output=True, text=True, env=env)
                if probe.returncode == 0:
                    if probe.stdout.strip() != run_id:
                        raise RuntimeError("Container ownership mismatch")
                    execute(["docker", "rm", "-f", name])
            except Exception:
                report["cleanupErrors"].append("owned-container-removal")
        for kind, name in [("volume", volume), ("network", network), ("network", edge_network)]:
            if name:
                try:
                    probe = subprocess.run(["docker", kind, "inspect", name, "--format", '{{index .Labels "' + LABEL + '"}}'], capture_output=True, text=True, env=env)
                    if probe.returncode == 0:
                        if probe.stdout.strip() != run_id:
                            raise RuntimeError("Resource ownership mismatch")
                        execute(["docker", kind, "rm", name])
                except Exception:
                    report["cleanupErrors"].append("owned-" + kind + "-removal")
        try:
            report["existingContainersPreserved"] = baseline.issubset(set(execute(["docker", "ps", "-q", "--no-trunc"]).splitlines()))
        except Exception:
            report["existingContainersPreserved"] = False
        if report["cleanupErrors"] or not report.get("existingContainersPreserved"):
            report["verdict"] = "BLOCKED"
        # Always erase credentials, private keys, browser profiles and raw logs.
        try:
            shutil.rmtree(directory)
        except OSError:
            report["cleanupErrors"].append("owned-directory-erasure")
            report["verdict"] = "BLOCKED"
        report["ephemeralSecretFilesErased"] = not directory.exists()
        report["totalDurationMs"] = round((time.monotonic() - started) * 1000)
        ownership(completed=not report["cleanupErrors"] and report["ephemeralSecretFilesErased"])
        report_path.write_text(json.dumps(report, indent=2) + "\n")
        report_path.chmod(0o600)
        print(json.dumps(report, indent=2))
        print("Sanitized result file:", report_path)
    return 0 if report["verdict"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
