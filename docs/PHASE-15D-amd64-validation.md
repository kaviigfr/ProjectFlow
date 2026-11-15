# Phase 15D — Linux AMD64 compatibility validation

2026-11-15 (Asia/Colombo), baseline `1fbe68b`. One focused local compatibility attempt; no hosted application/database access, deployment, full Maven suite, frontend build, browser/E2E, vulnerability scan, commit or push. Existing developer PostgreSQL and BossOwner resources were outside test ownership.

## Scope and exact artifact

Reused the existing artifact Dockerfile, security guard, entrypoint and free profile from [Phase 15C](PHASE-15C-hosting-validation.md); no application/deployment configuration changed. The verified local executable JAR has SHA-256 `b9b7d3555e0328e5556df00af541212065cc7895fe410494d5f977b1c58bf875` and size 61,492,963 bytes. Its embedded POM matches current source. No Maven packaging or dependency resolution was repeated.

Pinned multi-platform base indexes select their AMD64 manifests:

- `eclipse-temurin:25-jdk-noble@sha256:80f67fb3d6f76e2d817d98a4cc2a9cf05f054d4e6adc5e2144bde671d722e63f`
- `eclipse-temurin:25-jre-noble@sha256:e3b6f7887a50f20d8f07abf279d8a81a5953fb398a9555bd9edd56b9bd15968c`

Exactly one build was authorized, supervised with a **300-second wall-clock limit**:

```sh
docker build --platform=linux/amd64 --network=none --progress=plain \
  -f backend/Dockerfile.artifact -t projectflow-15d:amd64 backend
```

Build-step networking is disabled; registry manifest/image acquisition is separate. AMD64 base layers are different from the previously cached ARM64 layers and may require registry downloads. The host's Docker Linux VM is ARM64, so an AMD64 application would execute through local platform emulation, not on a native AMD64 host. Native Render performance cannot be inferred from emulation timings.

## Bounded runtime contract

A successful build is required before any runtime fixture starts. The prepared check requires the image's inspected architecture to equal `linux/amd64` and explicitly creates the application with:

```text
--platform linux/amd64
--memory 512m --memory-swap 512m --cpus 1 --pids-limit 128
--read-only --tmpfs /tmp:rw,noexec,nosuid,size=64m
```

Only test-owned fixtures are connected to the labelled disposable network. API and PostgreSQL host ports are loopback-only, ephemeral assignments. Cached native PostgreSQL 17 and a local HTTPS JWKS fixture provide platform-independent database/protocol services; this does not claim an AMD64 PostgreSQL test or real Supabase Auth session. Generated credentials and signing material remain private and are erased during teardown.

Database preparation applies V1–V7 with a separate restricted migration role; runtime has application DML without schema ownership/escalation, no Flyway-history access and no `auth.users` SELECT grant. The synthetic Auth table preserves its foreign key and enables RLS. JDBC uses hostname/certificate verification; Java trusts a disposable CA for the HTTPS test issuer. No TLS, JWT, CORS, RLS or tenant isolation relaxation is used.

The existing launcher enforces UID/GID 10001, Java 25, 192 MiB maximum heap, 128 MiB metaspace, 32 MiB code cache, 24 MiB direct memory, 512 KiB stacks, Serial GC, one active processor, ES256/expected audience, Hibernate validation and disabled Flyway/invitations. The free profile retains two Hikari connections and at most 16 Tomcat request threads. No limit is raised to compensate for emulation.

The single runtime attempt, if reached, has a **180-second startup deadline**, then identity/profile/organization persistence checks and approximately **60 seconds of idle health-only observation**. The whole fixture/check process is bounded at 420 seconds, with a termination/cleanup allowance. Health must return UP/200; anonymous, expired, wrong-audience and invalid-signature requests must return 401. Measurements distinguish cgroup peak/current memory from process RSS and record OOM events/state. No retry, fallback to ARM64 or system browser is permitted.

## Observed evidence and verdict

**Verdict: FAIL against the existing conservative memory-headroom acceptance gate. Functional AMD64/emulation compatibility: PASS. Native AMD64/Render sizing: UNVERIFIED.** The process did not crash or OOM; the failed criterion is resource margin, not authentication, database correctness or an application regression.

| Measurement / check | Actual evidence |
| --- | --- |
| Single AMD64 build | **PASS**, exit 0 in **198.525 seconds**, within 300-second limit |
| Image | `projectflow-15d:amd64`, ID `sha256:5e280654cb92cfe6f9aef44e51ab2ff8125a4949013a1325bf23450f59beb143` |
| Inspected image architecture | **linux/amd64** |
| Running application architecture / UID | `uname -m`: **x86_64**; UID **10001**, observed inside the owned application container |
| Actual memory/swap limit | `memory.max` **536870912 bytes**; swap **0** |
| Actual CPU/PID limits | `cpu.max` **100000 100000**; PID limit **128** |
| Startup to health UP | **35.379 seconds**, including start/poll overhead |
| Health endpoint | **HTTP 200**, status UP |
| Authenticated identity | **HTTP 200**, matching synthetic ES256 subject |
| Negative token requests | Anonymous, expired, wrong-audience and invalid-signature requests: **HTTP 401** each |
| Database operations | Profile **200**, organization create **201**, organization list **200**; independent SQL confirmed persisted organization |
| Role/migration checks | Seven successful migrations by the separate migrator; restricted runtime, no schema CREATE/migrator membership and no Auth SELECT grant |
| Idle observation | **60.947 seconds**, health-only polling, no additional business requests |
| Idle cgroup memory | **495.36–497.70 MiB**, final sample **495.91 MiB** |
| Peak cgroup memory | **503.07 MiB**, including native allocations/accounted cache |
| Maximum sampled process RSS / threads | **407.39 MiB / 26** total process threads |
| OOM/resource events | `oom`, `oom_kill`, `max`, `high`, `low`: **0** throughout recorded samples |
| Process state before cleanup | Running, `OOMKilled=false`; no unexpected exit or application exception observed |
| Whole fixture/start/API/idle/cleanup run | **105.663 seconds**, supervisor exit 0 |

Thirty-four memory/thread samples were collected. The cgroup high-water mark leaves **8.93 MiB (~1.74%)** under the ceiling; even idle use leaves only about 14–17 MiB. This misses the **15% headroom target already documented in Phases 15B/15C**, which requires a peak no greater than **435.20 MiB**. The harness's functional `success` result means its HTTP/persistence checks passed; it does not override the separate capacity acceptance criterion.

For comparison, Phase 15C's native ARM64 peak was **309.61 MiB**, versus this emulated AMD64 **503.07 MiB**. Emulation, architecture/JVM implementation and accounting may contribute; no measurements isolate their individual cost. Process RSS and cgroup memory are different measures, and reclaimable cache was not separately characterized. Therefore this conservative failed margin is **not proof that native AMD64 needs 503 MiB or cannot operate safely on Render**. It does prevent a justified 512 MiB production-suitability PASS from this evidence.

The actual PID 1 command line confirmed the original JVM caps and forced free profile, Flyway-off, Hibernate validation, ES256/audience and invitation-off settings. The process remained within the enforced cgroup ceiling without swap or OOM events. No JVM limit, security check or timeout was weakened to achieve the functional result. No startup retry, second build or fallback was performed.

### Cleanup — PASS

The fixture harness checked ownership labels before removing the three owned containers, their disposable network and anonymous PostgreSQL volume. Results:

- **Zero cleanup errors**, zero remaining owned containers/networks and zero new running containers.
- **Zero new volumes/networks**, with all baseline volume names/network IDs preserved.
- All **10** baseline running containers were still running at completion, including developer PostgreSQL and BossOwner resources. No existing container/database was stopped, restarted or modified.
- The private fixture workspace was erased, including test passwords, signing keys, tokens and certificates. Generated sensitive material was not printed or retained in the report.
- The local supervisor exited; no runtime fixture process remains. Forced container removal followed measurement; graceful shutdown under load was not tested.

The built image and ordinary build cache are retained as artifacts, not running fixtures; no global pruning was performed. Non-secret local evidence remains under `/tmp/projectflow-15d/`: `build-result.json`, `build.log`, `runtime-result.json`, `harness-result.json`, `platform-proof.json` and baseline resource-ID snapshots. The temporary harness contains no generated credentials after workspace erasure and is not committed.

### Next action

Do not repeat emulation or silently increase memory/paid hosting. Obtain a separately authorized **native Linux AMD64 runner**, reuse this verified artifact/profile and disposable fixture contract, and measure one bounded 512 MiB run with memory breakdown/headroom. A successful native run must still satisfy the agreed margin and all API/cleanup checks before claiming capacity. No new workflow, hosted runner invocation, deployment or resource was created in this session.

## Interpretation and remaining gates

The result is limited to the image, platform and observations actually recorded above. An unavailable or excessively slow emulation/download environment is **UNVERIFIED**, not evidence that the application fails on native AMD64. A memory limit in a planned command is not measured compliance; absent startup/metrics must never be reported as zero usage or zero OOM.

Even a passing small emulated run does not establish native Render cold-start speed, fractional-CPU capacity, sustained/concurrent load, long-term memory growth, public HTTPS behavior or hosted Supabase readiness. Existing hosted runtime/migration privileges, browser-role denial, tenant boundary checks, Auth lookup/session behavior, SMTP/invitation limitations, backups/recovery and monitoring remain pending as documented in [Phase 15B](PHASE-15B-free-hosting.md) and [Phase 15C](PHASE-15C-hosting-validation.md). No production-readiness or deployment authorization is granted.

## Focused checks and repository scope

- Verified unchanged JAR checksum and embedded POM against the prior successful ARM64 evidence.
- Checked the adapted temporary fixture harness's Python syntax, explicit AMD64 image/start assertions, strict memory/swap limits and ownership-fenced cleanup.
- No source, Dockerfile, application properties, credentials or existing QA suites modified. The only repository change is this report.
- Final report links/fences, image/JAR provenance, result consistency, explicit limits, negative-token outcomes and cleanup assertions, focused secret-pattern checks and `git diff --check`: **PASS**. The conservative memory-headroom assertion correctly records **FAIL**, not a hidden pass. No full test suite or broad scan was run.

**Safe to commit: YES, this evidence-only report. Safe native AMD64/Render deployment: not established; the memory margin gate remains open.**
