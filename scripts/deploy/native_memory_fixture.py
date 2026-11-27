"""Disposable TLS/PostgreSQL/ES256 fixture used only by the manual capacity probe."""
import json, os, pathlib, secrets, shutil, signal, subprocess, tempfile, time
import urllib.request, urllib.error, uuid, zipfile
from native_memory_support import LABEL, LIMIT, cleanup, command, memory_verdict, native_platform, write_json

def run(manifest, output):
    ROOT = pathlib.Path(__file__).resolve().parents[2]
    OUT = output
    native_platform()
    W = pathlib.Path(tempfile.mkdtemp(prefix='projectflow-native-memory-'))
    W.chmod(448)
    RUN = secrets.token_hex(6)
    NET = 'projectflow-native-memory-' + RUN
    DB = NET + '-db'
    ISSUER = NET + '-issuer'
    APP = NET + '-api'
    owned = []
    network = False
    VOLUME = NET + '-data'
    write_json(W / 'owner.json', {'run': RUN})
    write_json(manifest, {'run': RUN, 'workspace': str(W)})
    report = {'checks': {}, 'samples': []}
    stage = 'preparation'

    def checkpoint(code):
        with (OUT / 'diagnostics.log').open('a') as log:
            log.write(json.dumps({'checkpoint': code}) + '\n')
    checkpoint(stage)

    def interrupted(*a):
        raise RuntimeError('Bounded runtime interrupted')
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)

    def docker(*args, data=None):
        return command(['docker', *args], data=data)

    def save(name, text, mode=384):
        p = W / name
        p.write_text(text)
        p.chmod(mode)
        return p

    def create(name, *args):
        owned.append(name)
        return docker('create', '--pull=never', '--label', LABEL + '=' + RUN, '--name', name, '--network', NET, *args)

    def sql(query):
        return docker('exec', '-i', DB, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-U', 'postgres', '-d', 'postgres', data=query)

    def cert(name, san):
        command(['openssl', 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=' + name, '-keyout', str(W / (name + '.key')), '-out', str(W / (name + '.csr'))])
        ext = save(name + '.ext', 'subjectAltName=' + san + '\nextendedKeyUsage=serverAuth\n')
        command(['openssl', 'x509', '-req', '-in', str(W / (name + '.csr')), '-CA', str(W / 'ca.crt'), '-CAkey', str(W / 'ca.key'), '-CAcreateserial', '-out', str(W / (name + '.crt')), '-days', '1', '-extfile', str(ext)])
        (W / (name + '.key')).chmod(420)
        (W / (name + '.crt')).chmod(292)

    def http(path, method='GET', token=None, body=None):
        headers = {'Content-Type': 'application/json'}
        if token:
            headers['Authorization'] = 'Bearer ' + token
        req = urllib.request.Request(origin + path, data=json.dumps(body).encode() if body is not None else None, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=4) as r:
                raw = r.read()
                return (r.status, json.loads(raw) if raw else None)
        except urllib.error.HTTPError as e:
            return (e.code, None)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            return (0, None)

    def sample():
        raw = docker('exec', APP, 'sh', '-c', 'cat /sys/fs/cgroup/memory.current;cat /sys/fs/cgroup/memory.peak;cat /sys/fs/cgroup/memory.events;grep -E "VmRSS|Threads" /proc/1/status;grep -E "^(anon|file|kernel|shmem|inactive_file) " /sys/fs/cgroup/memory.stat')
        lines = raw.splitlines()
        d = {'seconds': round(time.monotonic() - started, 3), 'currentBytes': int(lines[0]), 'peakBytes': int(lines[1])}
        for line in lines[2:]:
            k, v = line.replace(':', '').split()[:2]
            d[k] = int(v)
        report['samples'].append(d)
    try:
        report['fixtureImageIds'] = {image: docker('image', 'inspect', image, '--format', '{{.Id}}') for image in ['postgres:17', 'node:24-bookworm-slim']}
        docker('image', 'inspect', 'projectflow-native-memory:ci', '--format', '{{.Id}}')
        report['imageId'] = docker('image', 'inspect', 'projectflow-native-memory:ci', '--format', '{{.Id}}')
        report['architecture'] = docker('image', 'inspect', 'projectflow-native-memory:ci', '--format', '{{.Os}}/{{.Architecture}}')
        if report['architecture'] != 'linux/amd64':
            raise RuntimeError('Incorrect image architecture')
        command(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Disposable Phase15E CA', '-keyout', str(W / 'ca.key'), '-out', str(W / 'ca.crt')])
        (W / 'ca.crt').chmod(292)
        cert('db', 'DNS:pf15e-db,IP:127.0.0.1')
        cert('issuer', 'DNS:pf15e-issuer')
        trust = secrets.token_hex(16)
        command(['keytool', '-importcert', '-noprompt', '-alias', 'fixture', '-file', str(W / 'ca.crt'), '-keystore', str(W / 'trust.p12'), '-storetype', 'PKCS12', '-storepass:env', 'NATIVE_MEMORY_STORE_PASSWORD'], env={**os.environ, 'NATIVE_MEMORY_STORE_PASSWORD': trust})
        (W / 'trust.p12').chmod(292)
        bootstrap, migrator, runtime = [secrets.token_hex(24) for _ in range(3)]
        user = str(uuid.uuid4())
        docker('network', 'create', '--label', LABEL + '=' + RUN, NET)
        network = True
        docker('volume', 'create', '--label', LABEL + '=' + RUN, VOLUME)
        env = save('db.env', 'POSTGRES_PASSWORD=' + bootstrap + '\n')
        create(DB, '--network-alias', 'pf15e-db', '--env-file', str(env), '-p', '127.0.0.1::5432', '-v', str(W) + ':/fixture:ro', '-v', VOLUME + ':/var/lib/postgresql/data', '--entrypoint', 'sh', 'postgres:17', '-c', 'cp /fixture/db.key /tmp/db.key && cp /fixture/db.crt /tmp/db.crt && chown postgres:postgres /tmp/db.key /tmp/db.crt && chmod 600 /tmp/db.key && exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/db.crt -c ssl_key_file=/tmp/db.key')
        docker('start', DB)
        end = time.monotonic() + 40
        while time.monotonic() < end:
            try:
                if sql('SELECT 1;') == '1':
                    break
            except RuntimeError:
                pass
            time.sleep(1)
        else:
            raise RuntimeError('Fixture DB readiness deadline')
        stage = 'restricted-fixture-roles'
        checkpoint(stage)
        sql("CREATE ROLE pf_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '" + migrator + "';CREATE ROLE pf_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '" + runtime + "';REVOKE CREATE ON SCHEMA public FROM PUBLIC;REVOKE CREATE,TEMPORARY ON DATABASE postgres FROM PUBLIC;CREATE SCHEMA auth;CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ);ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY;REVOKE ALL ON SCHEMA auth FROM PUBLIC;CREATE SCHEMA projectflow AUTHORIZATION pf_migrator;REVOKE ALL ON SCHEMA projectflow FROM PUBLIC;GRANT USAGE ON SCHEMA auth TO pf_migrator;GRANT REFERENCES(id) ON auth.users TO pf_migrator;INSERT INTO auth.users VALUES ('" + user + "','synthetic@example.test',now());")
        issuerout = W / 'output'
        issuerout.mkdir()
        save('issuer.mjs', "import https from 'node:https';import fs from 'node:fs';import crypto from 'node:crypto';\n    const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});const key={...publicKey.export({format:'jwk'}),kid:'fixture',alg:'ES256',use:'sig'};\n    const b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const now=Math.floor(Date.now()/1000);const p={iss:'https://pf15e-issuer:8443/auth/v1',aud:'authenticated',sub:process.env.USER_ID,iat:now,exp:now+900};\n    function token(p){const d=b({alg:'ES256',kid:'fixture',typ:'JWT'})+'.'+b(p);return d+'.'+crypto.sign('sha256',Buffer.from(d),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');}\n    fs.writeFileSync('/output/tokens.json',JSON.stringify({valid:token(p),expired:token({...p,exp:now-600}),wrongAudience:token({...p,aud:'wrong'})}),{mode:0o600});\n    https.createServer({key:fs.readFileSync('/fixture/issuer.key'),cert:fs.readFileSync('/fixture/issuer.crt')},(req,res)=>{if(req.url!='/auth/v1/.well-known/jwks.json'){res.writeHead(404);return res.end();}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({keys:[key]}));}).listen(8443,'0.0.0.0');\n    ", 420)
        env = save('issuer.env', 'USER_ID=' + user + '\n')
        create(ISSUER, '--user', str(os.getuid()) + ':' + str(os.getgid()), '--network-alias', 'pf15e-issuer', '--env-file', str(env), '-v', str(W) + ':/fixture:ro', '-v', str(issuerout) + ':/output', '--entrypoint', 'node', 'node:24-bookworm-slim', '/fixture/issuer.mjs')
        docker('start', ISSUER)
        end = time.monotonic() + 20
        while not (issuerout / 'tokens.json').exists() and time.monotonic() < end:
            time.sleep(0.5)
        tokens = json.loads((issuerout / 'tokens.json').read_text())
        libs = W / 'lib'
        libs.mkdir()
        with zipfile.ZipFile(ROOT / 'backend/target/backend-0.0.1-SNAPSHOT.jar') as z:
            for n in z.namelist():
                if n.startswith('BOOT-INF/lib/') and n.endswith('.jar'):
                    (libs / pathlib.Path(n).name).write_bytes(z.read(n))
        port = docker('port', DB, '5432/tcp').split(':')[-1]
        source = save('Migrate.java', 'import org.flywaydb.core.Flyway;public class Migrate {public static void main(String[] a){Flyway.configure().dataSource(System.getenv("MIGRATE_URL"),"pf_migrator",System.getenv("MIGRATE_PASSWORD")).schemas("projectflow").defaultSchema("projectflow").createSchemas(false).locations("filesystem:"+a[0]).load().migrate();}}')
        stage = 'dedicated-migration'
        checkpoint(stage)
        command(['java', '--class-path', str(libs / '*'), str(source), str(ROOT / 'backend/src/main/resources/db/migration')], env={**os.environ, 'MIGRATE_URL': 'jdbc:postgresql://127.0.0.1:' + port + '/postgres?sslmode=verify-full&sslrootcert=' + str(W / 'ca.crt'), 'MIGRATE_PASSWORD': migrator}, timeout=60)
        sql('GRANT USAGE ON SCHEMA projectflow TO pf_runtime;GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA projectflow TO pf_runtime;REVOKE ALL ON projectflow.flyway_schema_history FROM pf_runtime;')
        inventory = sql(
            "SELECT string_agg(version || ':' || success::text, ',' ORDER BY installed_rank) "
            "FROM projectflow.flyway_schema_history WHERE version IS NOT NULL;")
        report['checks']['v1ToV10Migrations'] = inventory == ','.join(
            f'{version}:true' for version in range(1, 11))
        report['checks']['runtimeNoAuthSelect'] = sql("SELECT NOT has_any_column_privilege('pf_runtime','auth.users','SELECT');") == 't'
        report['checks']['runtimeRestricted'] = sql("SELECT NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls) AND NOT has_schema_privilege('pf_runtime','projectflow','CREATE') AND NOT pg_has_role('pf_runtime','pf_migrator','MEMBER') FROM pg_roles WHERE rolname='pf_runtime';") == 't'
        pub = W / 'public'
        pub.mkdir()
        for name in ['ca.crt', 'trust.p12']:
            shutil.copyfile(W / name, pub / name)
            (pub / name).chmod(292)
        env = save('api.env', '\n'.join((k + '=' + v for k, v in {'PORT': '8080', 'DB_URL': 'jdbc:postgresql://pf15e-db:5432/postgres?sslmode=verify-full&sslrootcert=/fixture/ca.crt&connectTimeout=5&socketTimeout=15', 'DB_USERNAME': 'pf_runtime', 'DB_PASSWORD': runtime, 'SUPABASE_JWT_ISSUER': 'https://pf15e-issuer:8443/auth/v1', 'SUPABASE_JWKS_URI': 'https://pf15e-issuer:8443/auth/v1/.well-known/jwks.json', 'JAVA_TOOL_OPTIONS': '-Djavax.net.ssl.trustStore=/fixture/trust.p12 -Djavax.net.ssl.trustStorePassword=' + trust}.items())) + '\n')
        stage = 'single-512MiB-start'
        checkpoint(stage)
        create(APP, '--platform', 'linux/amd64', '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '128', '--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--env-file', str(env), '-p', '127.0.0.1::8080', '-v', str(pub) + ':/fixture:ro', 'projectflow-native-memory:ci')
        started = time.monotonic()
        docker('start', APP)
        origin = 'http://127.0.0.1:' + docker('port', APP, '8080/tcp').split(':')[-1]
        end = started + 180
        while time.monotonic() < end:
            if docker('inspect', APP, '--format', '{{.State.Running}}') != 'true':
                raise RuntimeError('Backend exited during startup')
            sample()
            status, body = http('/actuator/health')
            if status == 200 and body.get('status') == 'UP':
                break
            time.sleep(2)
        else:
            raise RuntimeError('Bounded backend startup timeout')
        checkpoint('health-ready')
        report['startupSeconds'] = round(time.monotonic() - started, 3)
        report['checks']['health'] = True
        stage = 'authenticated-api'
        checkpoint(stage)
        head, payload, sig = tokens['valid'].split('.')
        invalid = head + '.' + payload + '.' + ('A' if sig[0] != 'A' else 'B') + sig[1:]
        report['checks']['invalidSignature401'] = http('/api/v1/users/me', token=invalid)[0] == 401
        report['checks']['anonymous401'] = http('/api/v1/users/me')[0] == 401
        for key in ['expired', 'wrongAudience']:
            report['checks'][key + '401'] = http('/api/v1/users/me', token=tokens[key])[0] == 401
        status, body = http('/api/v1/users/me', token=tokens['valid'])
        report['checks']['identity200'] = status == 200 and body.get('id') == user
        report['checks']['profile200'] = http('/api/v1/users/me', 'POST', tokens['valid'], {'fullName': 'Phase15E Synthetic'})[0] == 200
        status, body = http('/api/v1/organizations', 'POST', tokens['valid'], {'name': 'Phase15E', 'slug': 'phase15e-' + RUN})
        report['checks']['organization201'] = status == 201
        report['checks']['organizationRead200'] = http('/api/v1/organizations', token=tokens['valid'])[0] == 200
        report['checks']['persistedOrganization'] = sql('SELECT count(*) FROM projectflow.organizations;') == '1'
        stage = 'idle-60s'
        checkpoint(stage)
        report['idleStartIndex'] = len(report['samples'])
        idle = time.monotonic()
        while time.monotonic() - idle < 60:
            sample()
            if http('/actuator/health')[0] != 200:
                report['checks']['idleHealth'] = False
                raise RuntimeError('Idle health failed')
            time.sleep(3)
        report['idleSeconds'] = round(time.monotonic() - idle, 3)
        report['checks']['idleHealth'] = True
        sample()
        report['effectiveLimits'] = docker('exec', APP, 'sh', '-c', 'cat /sys/fs/cgroup/memory.max;cat /sys/fs/cgroup/memory.swap.max;cat /sys/fs/cgroup/pids.max;cat /sys/fs/cgroup/cpu.max;tr "\\000" " " < /proc/1/cmdline')
        state = json.loads(docker('inspect', APP, '--format', '{{json .State}}'))
        report['oomKilled'] = state['OOMKilled']
        report['unexpectedExit'] = not state['Running']
        report['checks']['effectiveLimits'] = report['effectiveLimits'].splitlines()[:4] == ['536870912', '0', '128', '100000 100000']
        report['checks']['launchPolicy'] = all((flag in report['effectiveLimits'] for flag in ['-Xmx192m', '-XX:MaxMetaspaceSize=128m', '--spring.flyway.enabled=false', '--spring.jpa.hibernate.ddl-auto=validate', '--spring.security.oauth2.resourceserver.jwt.jws-algorithms=ES256', '--app.invitations.mode=disabled', '--app.invitations.outbox.worker-enabled=false']))
        report['checks']['nonRootAMD64'] = docker('exec', APP, 'id', '-u') == '10001' and docker('exec', APP, 'uname', '-m') == 'x86_64'
        sample()
    except Exception as e:
        report['failedStage'] = stage
        report['errorType'] = type(e).__name__
    finally:
        errors = []
        if APP in owned:
            try:
                state = json.loads(docker('inspect', APP, '--format', '{{json .State}}'))
                report['oomKilled'] = state['OOMKilled']
                report['unexpectedExit'] = not state['Running']
                report['restartCount'] = int(docker('inspect', APP, '--format', '{{.RestartCount}}'))
                logs = docker('logs', APP)
                report['logFlags'] = {code: code in logs for code in ['OutOfMemoryError', 'Started BackendApplication', 'APPLICATION FAILED TO START', 'Permission denied', 'configuration rejected']}
            except Exception:
                report['diagnosticsIncomplete'] = True
        try:
            result = cleanup(manifest)
            report['cleanup'] = result
        except Exception:
            report['cleanup'] = {'completed': False, 'errors': ['cleanup-inspection']}
        report['verdict'] = memory_verdict(report)
        if not report['cleanup']['completed']:
            report['verdict'] = 'FAIL'
        report.pop('effectiveLimits', None)
        samples = report['samples']
        if samples:
            peak = max((s['peakBytes'] for s in samples))
            report['peakBytes'] = peak
            report['headroomPercent'] = 100 * (LIMIT - peak) / LIMIT
        checkpoint('finished-' + report['verdict'])
        write_json(OUT / 'measurements.json', report)
        print('Native memory verdict: ' + report['verdict'])
    return {'PASS': 0, 'FAIL': 1, 'UNVERIFIED': 2}[report['verdict']]
