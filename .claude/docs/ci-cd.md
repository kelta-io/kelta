# CI/CD Pipeline

Source of truth: `.github/workflows/`. Verified against the workflow YAML — if a command
here disagrees with the YAML, the YAML wins.

## Shared environment (all workflows)

- **Runners:** every self-hosted job names one of the three homelab ARC sizes that all kelta-io
  repos share (homelab-argo `arc/README.md` → kelta-io sizes): `kelta-small` (change detection,
  gates, scripts, and the jobs that call `kubectl`: deploy, smoke-test, verify-kelta-billing,
  e2e-test, DORA; only this size mounts the `kelta-deployer` token), `kelta-medium` (Maven and npm
  builds and unit tests, image builds) and `kelta-large` (Testcontainers ITs and compose stacks:
  integration-tests, e2e, quickstart, templates, mcp-replay, upgrade). Each pod mounts the node's
  Docker socket and sets `TESTCONTAINERS_HOST_OVERRIDE` to the node IP.

```
JAVA_VERSION=25          NODE_VERSION=20          MAVEN_VERSION=3.9.9
MAVEN_OPTS=-Dmaven.wagon.http.retryHandler.count=10 ...
```

- Maven cache key: `maven-${runner.os}-${hashFiles('**/pom.xml')}` over `~/.m2/repository`.
- npm cache key: `npm-${runner.os}-${hashFiles('kelta-web/package-lock.json')}` over `~/.npm`.
- Change detection: `.github/path-filters.yml` drives a `changes` job that outputs which
  services changed (`runtime`, `gateway`, `worker`, `auth`, `ai`, `mcp`, `web`, `ui`,
  `cli_downloads`, `marketing`, `any_java`, `maven_build`, `java_audit`, `integration`, `e2e`, `quickstart`,
  `templates`, `mcp_replay`, `upgrade`, `workflows`, `ci_scripts`). Downstream jobs run only for changed paths; a `quality-gate` job passes if
  every *triggered* job passed (skipped jobs are allowed).

## `ci.yml` — Pull-request CI

Trigger: `pull_request` → `main`, plus `workflow_dispatch`, plus a weekly `schedule` (Mon 06:17 UTC) that skips the path filter, so only `templates`, `mcp-replay` and `dependency-audit-java` (plus the unconditional `worker-image-is-jvm` and `quality-gate`) run.

| Job | What it does |
|-----|--------------|
| `changes` | Path-filter detection (above). |
| `test-java` | Matrix `[gateway, worker, auth, ai, mcp]`. Builds runtime libs **`-DskipTests`**, then `mvn verify -f kelta-<svc>/pom.xml -B ${matrix.mvn_args}` — i.e. it tests only the *services*, never the runtime libs it just built. That is what `test-runtime` exists for. Per-entry `runner`: services with Testcontainers integration tests (gateway, worker, auth, ai) run on `kelta-large`, whose requests reserve node room for their containers; `mcp` runs on `kelta-medium`; gateway also gets `mvn_args: -Pintegration-tests`, the profile that turns on its failsafe suites. `scripts/ci/assert-integration-tests-ran.sh` then fails the job if an `*IntegrationTest` suite skipped every test. Uploads `java-test-results-<svc>` (surefire + failsafe XML) + `java-coverage-<svc>` (JaCoCo). |
| `test-runtime` | `mvn test` over the seven `kelta-platform/runtime/*` modules (~1,900 tests). Runs when the `runtime` path filter (`kelta-platform/**`) or `workflows` changed. **Why it's a separate job:** `test-java` builds these with `-DskipTests`, so before this existed their tests were compiled and never executed — the query engine, storage adapters and their DDL/SQL generation, flow engine, validation and `TenantContext` had zero CI coverage, and a FORMULA regression (#1281) sat on a green `main` for eleven days with its own test failing. Its own job rather than dropping `-DskipTests` above, so the suite runs once instead of once per service. Uploads `java-test-results-runtime`. |
| `test-rust-modules` | The Rust external modules (`kelta-modules/Cargo.toml` workspace: the `kelta-module` SDK crate and `kelta-billing`). Builds `kelta-modules/Dockerfile --target check` with `docker/build-push-action` (GHA cache scope `rust-modules-check`): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, on the toolchain `rust-toolchain.toml` pins — the runner needs only Docker. Nothing is pushed. Runs on the `rust_modules` filter (the workspace files, `sdk-rust/**`, `billing/**`, the Dockerfile, `docs/module-protocol/**`) or `workflows`; a Quality Gate dependency. |
| `test-frontend` | In `kelta-web`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run test:coverage` (Vitest, v8 coverage, **ratchet thresholds** in `vitest.config.ts` — the measured totals rounded down, so a coverage drop fails the job). Then **`kelta-ui/app`**: builds the `kelta-web` packages (formula → sdk → plugin-sdk → components — its `@kelta/*` types resolve through their built `dist/`), `npm ci`, **`npm run knip`** (KLT-706: any unused file/export/type/dependency fails the job; exceptions only in `knip.jsonc`, one comment each), `npm run typecheck`, **`npm run test:run`** (223 files, ~2,700 tests). The test step is newer than the rest: the job typechecked `kelta-ui/app` but never ran its tests, so the whole admin/builder + end-user UI suite gated nothing. **`NODE_VERSION` must stay ≥ 20.19** (pinned by `kelta-ui/app`'s `engines`) — on 18, jsdom's `html-encoding-sniffer` `require()`s an ES module and all 223 files fail to start with `ERR_REQUIRE_ESM` before a test runs. 20 also matches `kelta-ui/Dockerfile` (`node:20-alpine`). A **"Stability check" step (PLT-250)** re-runs `ReportViewPage.test.tsx` and `FieldEditor.test.tsx` 5x consecutively each, right after `Test kelta-ui` — these two files raced under CI-load contention and were fixed at the root cause (a shared `exporting` boolean; per-keystroke `userEvent.type`), not by raising `asyncUtilTimeout`, so this job's own log is the reusable evidence that the fix holds rather than a one-off green. Copy this pattern (name the file(s), loop 5x, `::group::` per iteration) for any future fix to a test that failed only under CI load. |
| `integration-tests` | Builds service JARs, pre-pulls images (`redis:7`, `nats:2.10`, `cerbos:0.42.0`, `s3mock:3.12.0`, `eclipse-temurin:25-jre`), pre-builds service images and the `kelta-billing-harness` image (`kelta-modules/Dockerfile` on the persistent `kelta-ci` builder, for `BillingModuleScenarioTest`; 25 min timeout for a cold cargo build), then `mvn verify -f kelta-test-harness/pom.xml -Pintegration-tests` (failsafe). `TESTCONTAINERS_RYUK_DISABLED=true`. Runs (as does `test-java`, which it needs) when the `integration` path filter (`any_java` + `kelta-test-harness/**` + `ci/maven-settings.xml` + `rust_modules`) or `workflows` changed; `ci/path-filters.test.ts` checks the wiring. |
| `e2e` | Builds JVM service images (`Dockerfile.jvm`) on the **persistent `kelta-ci` buildx builder** (see "CI image-build cache" below), spins up HEAD via `-f docker-compose.yml -f docker-compose.build.yml -f docker-compose.ci.yml -f docker-compose.ci-build.yml` (job-level `COMPOSE_FILE`: the base file alone pulls the pinned release, so the from-source override is what makes this test the PR), runs as **three matrix shards** (`E2E Tests (shard <n>/3)`, `fail-fast: false`; PLT-868 split it in two because the serial Playwright step was the whole PR critical path, PLT-986 into three because each half still took ~11 min), each with its own stack: `COMPOSE_PROJECT_NAME`, `CERBOS_CI_TAG`, the job concurrency group and the `e2e-report-shard-<n>` artifact all carry the shard number, and each runs `npx playwright test --shard=<n>/3` (auth-setup, a dependency project, runs in every shard; MCP smoke and baseline regeneration run in shard 2 only, the lightest by `playwright test --list --shard=n/3` — `ci/e2e-shards.test.ts` pins it). It runs Playwright (`mcr.microsoft.com/playwright:v<version>-noble`, where `<version>` is `@playwright/test` in `e2e-tests/package-lock.json`, read with `jq` at build time and passed as a `--build-arg`; the step fails if the lockfile has none) inside the compose network. Timeout 45 min. **kelta-mcp:** the job sets `COMPOSE_PROFILES=mcp`, which turns on `docker-compose.ci.yml`'s profile-gated `kelta-mcp` (built from `kelta-mcp/Dockerfile`, already JVM; in the bake list; `GATEWAY_URL=http://kelta-gateway:8080`, readiness healthcheck, so `up --wait` waits for it). Only this job and `mcp-replay` set the profile, so quickstart/templates/upgrade never build or start it. The `MCP smoke` step after the admin's first sign-in runs `ci/mcp-smoke.sh` — fresh tenant + bootstrap PAT, then `kelta mcp serve --source remote --mcp-url http://kelta-mcp:8080 --toolset all` over stdio from a throwaway `node:24-alpine` container on the compose network (detail: `testing.md` → MCP smoke test). Teardown names `--profile mcp` again: a `--profile` flag replaces `COMPOSE_PROFILES`. Uploads HTML report + traces. **Readiness gating:** `up -d --wait` is the only barrier before the tests run, so it has to be trustworthy. The gateway's healthcheck targets `/actuator/health/readiness`, which stays 503 until its route table is loaded — `RouteInitializer` is an `ApplicationRunner` and runs *after* the web server starts, so plain `/actuator/health` reports UP while every `/api/**` still 404s. That window used to surface as the first few minutes of specs failing and everything afterwards passing, which reads like a broken page but is pure startup ordering. See `architecture.md` → Gateway startup & readiness. **Runner image:** `kelta-e2e-runner:local` is built with `docker buildx build --load`. The job's `BUILDX_BUILDER` is the `docker-container` `kelta-ci` builder, which without `--load` keeps the result in its cache only. `docker run` then silently runs whatever older image of that tag the node already has, so the tests are not the branch's own. That is how the PLT-476 baselines were rendered from the previous spec (PLT-522). **Visual baselines:** both `docker run`s share one `--env-file` (`Write Playwright runner environment`). The step `Regenerate visual baselines` runs instead of `Run Playwright tests` in two cases: a same-repo PR whose diff touches `e2e-tests/.update-snapshots` (`changes` → `update_snapshots`), or a `workflow_dispatch` with `update_snapshots_ref`/`update_snapshots_specs`. That dispatch skips the path filter, so only `changes` and `e2e` run, and `e2e` checks out the target branch. The step runs `ci/update-snapshots.sh`, which runs `--update-snapshots` for the listed specs, commits only their `*-snapshots/*.png` plus the marker deletion to the head branch, and exits 1. It never runs for a `main` head, and the script rejects spec paths outside `e2e-tests/tests/`. The clone and push authenticate with **`ARGOCD_REPO_TOKEN`**, the same PAT `auto-merge.yml` uses, because a `GITHUB_TOKEN` push starts no workflow and the regenerated commit must get its own CI run. The concurrency groups (workflow and `e2e`) gain a `-update-snapshots-<branch>` suffix on such a dispatch, so two dispatches from `main` do not cancel each other. Flow and guards: `testing.md` → Updating visual baselines. |
| `quickstart` | K-3's CI enforcement of the README [Quickstart](../../README.md#quickstart), run the way a self-hoster runs it: **builds no Kelta image**. It removes any cached copy and pulls `ghcr.io/kelta-io/{kelta-auth,kelta-worker,kelta-gateway,kelta-ui}:${KELTA_VERSION}` (cold-pull time + image list in the step summary) (the release `.env.example` pins; base `docker-compose.yml` + `docker-compose.ci.yml`, which only strips host ports/container names, adds CI CORS env and bakes the cerbos config image), then `timeout 300` around `ci/quickstart-run.sh` — `docker compose up -d --wait` followed by a login-and-create-collection check (`ci/quickstart-check.sh`, piped over stdin — not bind-mounted, the remote runner daemon can't see the filesystem — into a `curlimages/curl` container on the compose network) — direct-login as the seeded admin, then `POST /default/api/collections`. Only that sequence is timed; the image pull (as the image build before it, so the number stays comparable with K-3's) happens first and isn't part of the 300s budget. The released `kelta-ui` is built for `VITE_API_BASE_URL=http://localhost:8080`; the check never drives the SPA (curl by service name), so the UI only has to come up healthy. HEAD is covered by `e2e`, not here — and a `KELTA_VERSION` bump in `.env.example` (with the four `${KELTA_VERSION:-X}` defaults in `docker-compose.yml`, moved together by `release.ts pin` — see `release.yml` → Cutting a release) is what moves this job to a new release. Before `Generate .env`, outside the timed window, the job sets up Node 24 and runs `node .github/release/release.ts check-pin`, which fails with `::error::` lines when `.env.example` and the compose defaults name different versions, the compose defaults disagree with each other, there are fewer than four of them, or `.env.example` has no `KELTA_VERSION=` line (`pinVersions`/`pinErrors` in `.github/release/lib.ts`). Default profile only (no `--profile ai`), matching what a first-time `docker compose up` actually starts. Timeout 20 min. **The documented first-run command must build the same image type this job builds.** Until 2026-09 both Quickstarts (README and kelta.io/docs) said `make up` — GraalVM native, ~24 GB for Docker — while this job only ever built JVM images, so the path every newcomer ran was untested and failed on a default Docker Desktop with `cannot allocate memory`. Both then said `make up-jvm`; since KLT-460 both say `docker compose up -d --wait` on the pulled release (this job's exact path) and keep `make up-jvm` as the from-source contributor path. `make seed` runs with `--no-deps` so it cannot recreate a JVM-built service from the native build-override definition. If this job ever switches what it runs, move the Quickstarts with it. |
| `templates` | Installs every tenant template under `examples/templates/*/` into **one fresh tenant** (`default`, nothing seeded) and checks the result. Runs when the `templates` path filter (`examples/templates/**`, `ci/templates-install-check.*`, `kelta-web/packages/cli/**`, the worker's `PackageController`/`PackageService`/`PackageImportService` that serve the CLI's `metadata apply`/`export`, and `.github/path-filters.yml`) or `workflows` matches, and on the weekly schedule, so a new template (e.g. a second one next to `crm/`) is picked up with no CI change. Brings up the same compose stack as `quickstart`, but **built from HEAD** the way `e2e` builds it (`COMPOSE_FILE` with `docker-compose.build.yml` + `docker-compose.ci-build.yml`, bake `--load` on `kelta-ci`): templates are written against the current CLI and API, and the release `quickstart` pulls lags `main`. A separate job so the quickstart's 300 s window times only the quickstart. Sign-in: `KELTA_BOOTSTRAP_ADMIN_PASSWORD` + `ci/admin-first-sign-in.sh`, then `ci/templates-install-check.sh` builds a throwaway `kelta-templates-runner:<project>` image (`node:24-alpine` + bash/coreutils/curl/jq, the built `kelta-web` CLI, the templates, the script; `docker buildx build --load` — without `--load` the `kelta-ci` builder keeps the image in its cache and `docker run` fails with exit 125), runs the script's own tests in it (`node --test ci/templates-install-check.test.ts`: fake templates against a stand-in auth/gateway), then runs it on the compose network capped at `--memory 1g --pids-limit 512`. Per template, in name order: `POST /auth/direct-login` → `KELTA_URL`/`KELTA_TENANT`/`KELTA_TOKEN` (never a browser login), `timeout -k 10 300 bash install.sh </dev/null` (install.sh is the one `kelta metadata apply metadata.json --yes`; the package carries the list views, dashboard and seed rows too), then each seeded collection's `meta.totalCount` (`GET /default/api/<c>?page[size]=1`) must equal the rows of its `records` sections in `metadata.json`, then `metadata.json` is applied a second time and must exit 0 with `created` 0 and `failed` 0 (KLT-666). Exits non-zero at the first failed install, timeout or count mismatch; a non-idempotent second apply fails the step after every template ran. The next step, `Template round-trip check` (`ci/templates-roundtrip-check.sh`, same image, also after a failed install step), exports each template, applies it to an empty sandbox, re-exports and diffs (`testing.md` → Template install and round-trip checks). **Timeouts:** 300 s per `install.sh`, 20 min for the install step (image build, self-test, up to three templates at the full 300 s — raise it when a fourth template lands), 10 min for the round-trip step, 8 min to start the stack, 50 min for the job. **Artifact:** on failure, `templates-logs` (compose logs of kelta-auth/worker/gateway/ui, postgres, redis, nats, cerbos, mailpit; 14 days). A timed-out *step* is a failure, so the dump still runs; a job-level cancel skips it, which is why every slow step has its own cap. **Why so bounded:** the first attempt (KLT-375) installed templates in `quickstart` with no step timeout; its `install.sh` wrapped the CLI in a shell function `kelta()` that called `"$KELTA"` (= `kelta`), i.e. itself, forking forever inside `$(...)` with no output until the job's 30 min limit — and on the unlimited host daemon it took the node down. |
| `mcp-replay` | **MCP call-count guard (K-12).** Replays the applicant-tracking template's MCP-only build (`examples/templates/applicant-tracking/mcp-replay/calls.json`, generated from the template's `metadata.json` by `generate.mjs`) through `kelta mcp serve --source remote --mcp-url http://kelta-mcp:8080 --toolset all` against a fresh tenant, and fails when the number of `tools/call` requests (retries included) is more than 20% over `mcp-replay/baseline.txt` (`ci/mcp-replay-compare.sh`, integer-safe: baseline 100 allows 120). No model or LLM key: the "prompt" is the checked-in call list. Runs on the weekly schedule and when the `mcp_replay` filter (`kelta-mcp/**`, `examples/templates/**`, `kelta-web/packages/cli/src/mcp/**`, `ci/mcp-replay.*`, `ci/mcp-replay-compare.*`, `.github/path-filters.yml`) or `workflows` matches. Stack: the `templates` job's HEAD build plus `COMPOSE_PROFILES=mcp` (kelta-mcp in the bake list). After the admin's first sign-in, `ci/mcp-replay.sh` bakes the CLI, the template and itself into a throwaway `kelta-mcp-replay:<project>` image, creates tenant `mcp-replay` + bootstrap PAT, replays the fixture, writes the count to `mcp-replay-count.txt` (copied out with `docker cp`, so a failed run still reports its partial count) and checks every template collection exists with the record count of its `metadata.json` `records` sections. `Report MCP replay call count` writes count / baseline / threshold to the step summary. **Timeouts:** 15 min for the replay step, 8 min to start the stack, 45 min for the job. **Artifact:** on failure, `mcp-replay-logs` (compose logs incl. kelta-mcp). Detail: `testing.md` → MCP replay call count. |
| `upgrade` | Boots the newest `v*.*.*` release reachable from HEAD, seeds it, upgrades it to HEAD on the same volumes and re-reads the data. Runs when the `upgrade` path filter or `workflows` matches. Detail: "Upgrade test" below. |
| `dependency-audit` | `node ci/dependency-audit.mjs` — `npm audit --omit=dev` over `kelta-web`, `kelta-ui/app`, `kelta-marketing` and `e2e-tests` (all-devDependencies, so its production tree is empty), diffed against `ci/npm-audit-baseline.json`. Fails on any **new** high/critical advisory in a production dependency. Deliberately a delta gate, not `--audit-level=high`: production deps already carried **33** high/critical advisories when the gate went in (the baseline was emptied in PLT-854; PLT-1114 re-listed es-toolkit `GHSA-mc5p-3gj7-h877` in `kelta-ui/app`, published after it, and listed parse5 `GHSA-wp8c-jm64-5g84` in `kelta-marketing`, whose only fix is parse5 8.x — a major bump), so a threshold gate would fail on day one, and a red `main` is a deploy outage rather than a signal. The baseline is debt to burn down — refresh it with `node ci/dependency-audit.mjs --update`, and only ever add an entry with a written reason. Needs no `node_modules` (audit resolves from the lockfile), so it skips the installs. Runs on `web`, `ui`, `marketing`, `e2e`, `npm_audit` (script + baseline) and `workflows`. |
| `dependency-audit-java` | `node ci/java-dependency-audit.mjs` — for each service (gateway, worker, auth, ai, mcp), Maven writes a **CycloneDX SBOM of the shipped classpath** (`org.cyclonedx:cyclonedx-maven-plugin:2.9.3:makeBom`, compile + runtime scope; test/provided/system excluded) after the runtime libs are installed, plus a synthetic SBOM `target/java-audit/otel-javaagent.cdx.json` for every **OpenTelemetry Java agent** version pinned in a `kelta-<svc>/Dockerfile{,.jvm}` GitHub-release URL — literal (`v2.25.0`) or an `ARG` with a default (it runs in-process with `-javaagent` but is on no Maven classpath). A Dockerfile that references the agent in a form the script cannot read **fails** the job rather than silently dropping the target, and a baseline target that is no longer scanned is reported as resolved. **OSV-Scanner** (pinned binary, sha256-checked — the runner's remote Docker daemon cannot bind-mount, so not the container image) checks every component against osv.dev. Fails on a high/critical advisory (CVSS ≥ 7, or a GHSA HIGH/CRITICAL label on any id of the group) not in `ci/java-audit-baseline.json` — the same delta gate as `dependency-audit`. An advisory is baselined when **any** of its ids is listed for that target (a newly added alias cannot turn it "new"), every baselined id **must** have a line in `_reasons` (the check fails otherwise), and `--update` keeps only reasons for ids still present and names the ones still missing. osv-scanner's own pom resolver is not used: it cannot resolve the unpublished `io.kelta` SNAPSHOTs, and the SBOM is the classpath Spring Boot's dependency management actually produces. An SBOM with no components, or any scanner exit other than 0/1, fails. Out of scope: base images, the JRE, OS packages. Runs on `any_java`, `java_audit` (script + baseline), `maven_build`, `workflows`, **and the weekly schedule**; a red result on a PR that does not touch dependencies means an advisory was just published — upgrade, or baseline it with a reason. 30-min timeout. Uploads the SBOMs as `java-sboms`. Script tests: `ci/java-dependency-audit.test.ts`. |
| `test-marketing` | In `kelta-marketing` (Node **22**, matching its Dockerfile — every other frontend job is on 20): `npm ci`, `npm test` (Vitest route/deploy guards + `docs-engine.test.ts` content/wiring guards), `npm run build` (Astro static + Pagefind index; the docs collections read `../docs/authoring` and `../kelta-web/packages/cli`, present in the full checkout). The guards are what keep `/pricing` off the public site (CHARTER.md §2 red zone) and the k8s manifest pointed at Harbor. |
| `lint-workflows` | `actionlint` over `.github/workflows/`, pinned to 1.7.12, runner labels declared in `.github/actionlint.yaml`. Exists because a `secrets` context in an `if:` condition broke the whole of `ci.yml` — GitHub exposes `secrets` only to `with:`, `env:` and `run:`, never to `if:`. That failure does not look like a red build: the file does not parse, so **no jobs run at all** (not even `Detect Changes`), the run is named after the file path rather than "CI", and the PR reads as though CI simply has not started. A YAML parse calls the broken file valid; actionlint reports `context "secrets" is not allowed here`. **shellcheck is on.** It started off (`-shellcheck=`) because the workflows carried 22 findings (19× SC2086, 2× SC2129, 1× SC2034, all info/style/warning); those were fixed — unquoted `$GITHUB_PATH`/`$GITHUB_OUTPUT` redirects, an unquoted `kubectl` label selector, per-line redirects grouped into one block, and a dead `result_var` in `quality-gate` — so every `run:` script is linted like any other shell. Fix new findings rather than re-disabling it. The `constant expression "false"` ignore is narrow: two CI-DB steps are disabled on purpose and actionlint's advice to delete their `if:` is wrong for them. It no longer runs any `ci/` script's tests — those moved to `test-ci-scripts`. |
| `test-ci-scripts` | The `ci/` scripts' own tests plus static checks, on `kelta-small`, Node **24** (the `.test.ts` files rely on native type stripping), `timeout-minutes: 10`. Runs when the `ci_scripts` path filter (`ci/**`, `scripts/ci/**`, and every input of the public endpoint index `ci/endpoint-index.ts` — controller sources, runtime-core's router, `RouteConfigService`/`RouteInitializer`/`RouteAuthorizationFilter`, the gateway `application.yml`, kelta-auth's `config/`, the system-collection definitions, `TenantProvisioningHook`, `docs/authoring/**` and the marketing docs pages) or `workflows` matches. Steps: install `curl`/`jq`/`timeout`/`xz` with apt only if the runner image lacks one; download shellcheck **0.10.0** from its GitHub release with a pinned sha256 (not apt — the distro package tracks the runner base image, and an old 0.7.x reported an SC2140 that current releases do not, failing the job's first PR); `node --test ci/*.test.ts` as one glob; `bash` each `ci/*.test.sh` (`nullglob`, so zero matches passes); `bash -n` over every `ci/*.sh` and `scripts/ci/*.sh`; `shellcheck` over the same files at its default severity — the level actionlint already applies to `run:` scripts in `lint-workflows`. **Rule:** a `ci/` script's tests live next to it as `ci/<name>.test.ts` or `ci/<name>.test.sh`; the globs pick a new one up with no workflow edit. Exists because #1675 changed `ci/update-snapshots.sh` while its tests ran only in `lint-workflows` (gated on `workflows`), so they were skipped and the script broke; #1680's point fix (adding `ci/update-snapshots.*` to `workflows`) is superseded by the `ci_scripts` filter. Every `ci/*.test.*` file runs here today; two also run elsewhere on purpose — `ci/templates-install-check.test.ts` inside the `templates` job's runner container, `ci/upgrade-verify.test.sh` in the `upgrade` job's seed/verify image. A test file this job cannot run must be named in a comment in the job with the reason and the job that runs it. |
| `worker-image-is-jvm` | Unconditional (no path filter; also on the weekly schedule). Fails unless the `worker` leg of `build-and-publish-containers.yml` builds from `kelta-worker/Dockerfile.jvm`. Production moved the worker to the JVM because the in-process JAR module loader could not run on a native image; module-platform part 9g deleted that loader (every module is an external HTTP service), but going native again is its own decision with its own validation, so this check keeps the one-line switch deliberate. Change it in that change. A Quality Gate dependency. |
| `quality-gate` | Green iff all triggered jobs passed (`failure`/`cancelled` fail it; `skipped` passes — every path-filtered job, `templates`, `mcp-replay` and `upgrade` included). |

### CI image-build cache (`e2e` / `quickstart`)

`e2e` builds `kelta-auth`/`kelta-worker`/`kelta-gateway` from `Dockerfile.jvm` via
`docker buildx bake --builder kelta-ci` (`quickstart` bakes only the CI cerbos image; it pulls the
Kelta services). The runner mounts the node's Docker socket, and the
"Set up Docker Buildx (persistent kelta-ci builder)" step creates the named
`docker-container` builder once per node and reuses it after that. A new runner pod
re-registers it and attaches to the existing `buildx_buildkit_kelta-ci0` container and its
`_state` volume. Its layer cache and the Dockerfiles' per-service `~/.m2` cache mounts
(`id=kelta-m2-<service>`) therefore persist across runs. The Dockerfiles bind-mount the
freshly installed runtime jars into the builder stage rather than `COPY`ing them, so a runtime
source change no longer invalidates dependency resolution.
The `e2e`/`templates`/`mcp-replay` bakes and `upgrade`'s HEAD bake tag their `--load` images with
compose's `<project>-<service>` names (`--set <service>.tags=${COMPOSE_PROJECT_NAME}-<service>`),
so `docker compose up` starts the bake's labelled images instead of building its own. Before
PLT-1064 (which re-landed the unmerged PLT-1030/PLT-1056 fixes) they were untagged and `up`
rebuilt every service from cache: unlabelled, with the original build's old `Created`, so a
concurrent job's `ci/docker-reclaim.sh` removed them between `up`'s build and its container create
("No such image: ci-<run>-e2e1-kelta-worker:latest").
The jobs still set `BUILDX_BUILDER: kelta-ci` because any build `up` does run uses the
**current** builder; without the variable that is the cold default builder, and Quickstart's
300 s window ran out mid-build.
The `e2e`/`templates`/`mcp-replay` bakes retry once, and only on Maven's negative-cache line
("This failure was cached in the local repository"), after pruning the builder's `exec.cachemount`
records. A dependency the mirror itself does not serve yet ("Could not find artifact … in
nexus-maven-public", e.g. an AWS SDK release Dependabot bumps to the same day) is not retried: the
rebuild gets the same 404 (run 47551427478), and the host-Maven `Test worker` job fails on it too.

**Before 2026-10-06 every build here ran cold.** `setup-buildx-action` made a throwaway
builder per job, and the `--set *.cache-from/to=type=gha` flags were a silent no-op: buildx drops
`gha` cache entries when `ACTIONS_RUNTIME_TOKEN` is not in its environment, and a plain `run:`
step never has it. Each build re-fetched ~11.7k artifacts from Nexus (~390k requests/day); the
Nexus `/repository/**` route is no longer access-logged by Traefik (homelab-argo#416). The
deploy workflow's `build-push-action` legs *do* get the token, so their per-service `gha` cache
is real. To reclaim space on a node: `docker buildx prune --builder kelta-ci`.

### Shared Docker daemon: per-run cerbos tag + disk reclaim (`e2e` / `quickstart` / `templates` / `mcp-replay` / `upgrade`)

All five compose jobs run on the node's one Docker daemon, often at the same time. Their Kelta
services resolve to per-run `<COMPOSE_PROJECT_NAME>-<service>` images, but `docker-compose.ci.yml`
gives cerbos an explicit `image:`, so it is **`kelta-cerbos-ci:${CERBOS_CI_TAG:-local}`**. Each
job sets `CERBOS_CI_TAG` to `<run_id>-<run_attempt>-<job>` (`local` stays the default for a
hand-run compose), and its `Stop stack` step removes that tag with an explicit
`docker image rm … || true` — `down --rmi local` skips images that have a custom `image:` tag.

Every job's last step runs `ci/docker-reclaim.sh` (#1794), which removes unused images older
than 24 h (except those compose or the workflows name), default-builder cache older than 24 h, and trims the `kelta-ci` builder to 20 GB.
`docker image prune --filter until=` ages an image by its **`Created`** time, and a build served
from the warm `kelta-ci` cache keeps the *original* build's `Created` — weeks old for cerbos,
whose `docker/cerbos/` context rarely changes. So a freshly `--load`ed image counted as old and
unused, and another job's reclaim could delete it between this job's bake and its `up`. That
broke run 38854982805 (PR #1810): `Start stack` → `No such image: kelta-cerbos-ci:local`
(PLT-618). The fix has two parts:
- **Per-run tag:** jobs no longer share one cerbos tag, so one job's bake or teardown cannot
  retag or remove the image another job is about to start.
- **Load-time label:** every bake `--load` (and the upgrade job's runner image) is labelled
  `io.kelta.ci.loaded-at=<epoch>`. The reclaim prune skips labelled images
  (`--filter label!=io.kelta.ci.loaded-at`) and removes them only once that label is older
  than the age, one tag at a time and never forced, so a job's image survives every other
  job's reclaim for 24 h however old its `Created` is.

The same race hit third-party images (KLT-638, run 39345314427: `Start stack` → `No such image:
axllent/mailpit:latest`): every upstream image is older than 24 h, so once no container used it
an `image prune --all` on another job deleted it between this job's pull and its `up`. The
reclaim therefore has no `--all` prune. `docker image prune` removes dangling images only; tagged
unlabelled images older than the age are removed one tag at a time (never forced), **except** a
keep-list of every `image:` in the checkout's `docker-compose*.yml` and every `docker pull` /
`FROM` image in `.github/workflows/*.yml` (`${VAR:-default}` read as its default; extra refs via
`DOCKER_RECLAIM_KEEP`). With no keep-list to read, it keeps every tagged unlabelled image and
prints a `::warning::`. A new compose service or workflow helper image is kept automatically.

Testcontainers images are on the keep-list too (PLT-835, run 40274511009: `Test auth` →
`No such image: postgres:15-alpine`). Testcontainers finds an image locally, skips its pull and
then creates the container; a concurrent job's reclaim on the shared daemon deleted the image in
that window. The keep-list scans the checkout's `*.java` sources (not `node_modules`/`target`) for
`name:tag` literals passed to `DockerImageName.parse(...)` or a `...Container(...)` constructor, or
assigned to an `...IMAGE = "..."` constant — so a new Testcontainers image is kept automatically
as long as it is written in one of those shapes.

Not covered: the released `ghcr.io/kelta-io/*` images that `quickstart`/`upgrade` *pull* carry
no label and an old `Created`. If one is pruned before `up`, compose pulls it again (only a
prune landing inside `up`'s own image-check → create window could still fail it).

> **Java dependencies are scanned by `dependency-audit-java`** (OSV-Scanner over Maven-resolved CycloneDX SBOMs, no API key). OWASP dependency-check is still declared in `kelta-platform/pom.xml` `<pluginManagement>` but never runs — it was blocked on an `NVD_API_KEY` the NVD API rejects — and can be removed together with the untouched `dependency-check-suppressions.xml` template.

## `build-and-publish-containers.yml` — Post-merge deploy

Trigger: `push` → `main` (path-filtered), plus `workflow_dispatch`.

Concurrency is `build-deploy-<ref>` with **`cancel-in-progress: false`** — runs queue behind
the in-flight one. It used to cancel: #1579's worker fix merged, #1581 (gateway-only) landed
15 minutes later, cancelled #1579's run, and #1581's run path-diffed only its own push, so the
worker was never rebuilt and sat undeployed with a green `main`. Queueing alone is not enough —
GitHub collapses the *pending* queue to the newest run, so a push that lands during a build
may still never get a run of its own. That is why this workflow's `changes` job differs from
CI's: a "Resolve diff base" step asks the Actions API for the newest **successful** run of this
workflow on the branch and passes its `head_sha` to `dorny/paths-filter` as `base`. Whatever
run does execute therefore diffs against what is actually deployed and picks up every commit
since. Falls back to `github.event.before` (the push range) when no prior success exists or
the API is unreachable; `force_build_all` on dispatch still overrides everything. The job holds
`actions: read` for that API call. Note a `.github/workflows/**` change sets `workflows=true`,
which forces every leg to build — so merging a change to this file redeploys everything.

1. `changes`, `test-java`, `test-runtime`, `test-frontend` — same as CI. `test-frontend` here
   previously ran **kelta-web only**, so `kelta-ui/app` was validated nowhere on `main`; it now
   mirrors CI (build packages → install → typecheck → `test:run`).
   `build-and-push` gates on all three test jobs (`result != 'failure'`), so a runtime-module
   regression stops images from building rather than shipping.
2. **`build-and-push`** — matrix `[gateway, worker, worker-migrate, auth, ui, ai, mcp,
   cli-downloads, marketing]`. Docker buildx → pushes to
   `harbor.rzware.com/emf/emf-<svc>:latest` and `:main-<short-sha>`. The shared `build-args`
   block passes `VITE_API_BASE_URL=https://api.kelta.io`, which only the `ui` leg reads: that is
   where the hosted kelta.io UI gets its gateway URL. `kelta-ui/Dockerfile`'s own default is
   empty, i.e. same-origin (relative `/api/...`; the bundled `nginx.conf` does not proxy `/api`,
   so a bare build needs a reverse proxy in front), so an image built from source with no args
   never points at the hosted API. Every leg builds from the
   repo root (`context: .` — `marketing` used to override it to its module dir, and stopped when
   its docs engine started reading `docs/authoring/` and the generated CLI docs from outside the
   module; see *Marketing site*. actionlint rejects `matrix.context` once no entry defines it).
   Per-service GHA cache scope. Immediately after each leg's "Build and
   push ${{ matrix.service }}" step, a **"Verify image pushed to Harbor"** step re-queries the
   manifest it just pushed (up to 6 attempts, 5s apart, ~30s budget) and fails *that leg* if the
   tag never becomes queryable — catching a lagging or silently-failed push at the leg that has
   the context (it just pushed), rather than three jobs later in `deploy` with no timing
   information. `deploy`'s existing `needs.build-and-push.result != 'failure'` gate already
   turns a failed leg into "don't bump this image", so no new gating logic was needed there.
   Added by PLT-236 after investigating run 35039447057 (`gh-run-35039447057`): `emf-worker`
   404'd on Harbor for the full 14-attempt/~140s budget in `deploy`, but the actual root cause
   was **not** registry read-after-write lag — `test-frontend`'s `Test kelta-ui` step failed at
   `2026-09-16T00:22:07Z`, which skipped the *entire* `build-and-push` job (all matrix legs,
   0 steps ran on any of them, confirmed via the Actions API) through its
   `needs.test-frontend.result != 'failure'` gate. No push ever happened for
   `emf-worker:main-66a7114` — there was nothing for Harbor to lag behind. `deploy` started at
   `00:22:12Z` and its first `verify_image_exists()` attempt at `00:22:16Z` (per the source run)
   was checking a tag that could never appear; it correctly refused to bump after exhausting
   retries, but the two prior fixes (PLT-230, PLT-232) had both assumed lag and widened that
   retry window, which could never fix a tag that was never pushed. The post-push check above
   does not change this specific failure mode (a fully-skipped leg still skips its own
   verify step) — it guards the *other* failure mode, a leg that did run its push but Harbor
   hasn't caught up yet or the push silently no-op'd.
2b. **`build-and-push-modules`** — the `kelta-billing` external module, on the `rust_modules`
   filter. Its own job, not a matrix leg: it pushes to its own Harbor project with its own robot
   (see *Rust external modules* below). Builds the Dockerfile's `check` target first (fmt,
   clippy, tests), then pushes `harbor.rzware.com/kelta-modules/kelta-billing:latest` and
   `:main-<short-sha>` and re-queries the manifest like the other legs. `deploy` gates on it too.
3. **`deploy`** — checks out `homelab-argo`, runs kustomize to bump image tags (verifies
   each image exists on Harbor first — `verify_image_exists()` retries the manifest check up
   to 14 times, 10s apart (~130s / 2m10s total budget), since Harbor can briefly lag behind a
   successful push before the tag is queryable, especially for a service checked later in the
   `bump()` sequence; each failed attempt logs the HTTP status code it got back, and the step
   still fails with `::error::Refusing to bump ...` if every retry comes back non-200), commits
   to `homelab-argo`. ArgoCD then syncs. The billing module's tag is bumped in homelab-argo's
   `kelta-billing/` overlay (its own namespace and ArgoCD app), verified with the
   `HARBOR_MODULES_*` robot; with no such overlay it warns and deploys nothing. Left unchanged by PLT-236 — it stays a defensive
   fallback for a leg that reports success without the new build-and-push-side check running
   (e.g. `workflow_dispatch` with `push_images=false` legitimately skips both the push and the
   post-push verify).
4. **`smoke-test`** — waits for k8s rollouts; `curl .../actuator/health/liveness` on gateway
   + worker; then (only when cli-downloads was rebuilt) downloads and executes the CLI binary.
4b. **`verify-kelta-billing`** — its own job (`needs: [changes, deploy]`), only when the deploy
   succeeded and this run rebuilt the billing module (`rust_modules`): waits for
   `kelta-billing/kelta-billing` to run the pushed tag and reads its manifest **from a worker
   pod** — the one caller its ingress NetworkPolicy admits. **Not a smoke-test step, on purpose:**
   deploying the module installs it on no tenant and the platform does not depend on it, so a
   failure here fails the run visibly but must never roll the platform back. It is therefore not
   in `rollback-on-smoke-failure`'s `needs`; `ci/verify-kelta-billing-job.test.ts` guards that.
   **The CLI check keys on two different values and they can disagree:** `CLI_VERSION` is baked
   in as `1.0.<run_number>`, but ArgoCD only rolls when the image *tag* `main-<short-sha>`
   changes. A rebuild at an already-deployed commit (`workflow_dispatch` with
   `force_build_all=true`, a re-run) pushes an identical tag, so nothing rolls, the pod keeps
   serving the earlier run's version, and the version poll times out on a perfectly good
   deploy. The step now compares the running tag to the pushed tag first and asserts against
   the *served* version when they match. Don't reintroduce a bare `1.0.<run_number>` assertion.
5. **`rollback-on-smoke-failure`** — `git revert HEAD` in `homelab-argo` if smoke fails.
   **It reverts the whole image bump, not just the failing service** — a false failure in one
   smoke step rolls back every service in that commit. Run 31510066633 reverted a gateway +
   worker bump whose own health steps had already passed, because the cli-downloads version
   check timed out on an unchanged tag.
6. **`e2e-test`** — Playwright against production (`app.kelta.io`, `api.kelta.io`) using
   E2E token + Authentik secrets. Timeout 25 min. Uploads failing pod logs as the `bug-context` artifact; the RZWare fleet's `gh-failures` job files the bug task from the run.
   Also builds `@kelta/cli` (`kelta-web`: formula+sdk, then cli) so the CLI smoke spec
   (`e2e-tests/tests/admin/cli-smoke.spec.ts`) can spawn the built binary entry against the
   deployed stack via the pre-issued `E2E_API_TOKEN` (env-override auth path); the spec
   self-skips when the dist is absent.
   **Chromium:** the specs run inside `mcr.microsoft.com/playwright:v<version>-noble`, not on the
   runner host. `<version>` is read with `jq` from
   `.packages["node_modules/@playwright/test"].version` in `e2e-tests/package-lock.json` (the
   step fails with `::error::` when it is missing), the same rule as the PR `e2e` job. Like that
   job, it bakes `e2e-tests` (with `npm ci`) and the host-built `kelta-web` tree (at `/kelta-web`,
   so the CLI specs' relative `kelta-web/packages/cli/dist` path still resolves) into a runner
   image with `docker buildx build --load`, rather than bind-mounting the workspace. The `E2E_*`
   values and secrets reach the container through an `--env-file` under `$RUNNER_TEMP`; after
   the run `playwright-report/` and `test-results/` are `docker cp`'d back into `e2e-tests/` for
   the upload steps, and the container, image and env file are removed.
   **Why not the host:** the runner image (`.github/runner/Dockerfile`, `FROM
   ghcr.io/actions/actions-runner:latest`) has **focal** apt sources. Playwright 1.64 dropped its
   ubuntu20.04 builds (PLT-808), and PLT-808's workaround (`PLAYWRIGHT_HOST_PLATFORM_OVERRIDE:
   ubuntu24.04-x64`) made `npx playwright install --with-deps chromium` ask apt for the noble
   package names (`libasound2t64`, `libglib2.0-0t64`, `fonts-unifont`, …), which focal does not
   have — apt exited 100 with `Unable to locate package` on every `main` deploy (PLT-818;
   re-filed as PLT-825). No PR check runs this job, so nothing caught it before merge:
   `ci/e2e-test-job.test.ts` (run by `test-ci-scripts`) now fails a PR whose `e2e-test` job sets
   `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE`, runs `--with-deps`/`playwright install`, or stops taking
   the noble image tag from `e2e-tests/package-lock.json`.
   Dropping `--with-deps` would only move the failure to Chromium launch (a noble build on
   focal's glibc). Rebuilding the runner on a newer base would also fix it, but needs a runner
   rollout in the cluster.
   Because ArgoCD rolls the worker out **asynchronously** after `deploy` commits the tag,
   this job first blocks until the `emf-worker` Deployment targets **this commit's**
   `main-<short-sha>` image and its rollout is fully complete (all pods on the new
   revision) — *then* polls `/api/collections` for data readiness. Without the rollout gate,
   the gateway load-balances to not-yet-updated pods that 404 brand-new endpoints, and the
   data poll can't detect it (it hits an endpoint that exists on the old image too).

## `auto-merge.yml`

Two paths, squash strategy, both using `ARGOCD_REPO_TOKEN` (a PAT, so the merge push
triggers the downstream publish workflow):

- **human** — PRs labeled `autopilot` from `cklinker` or `github-actions[bot]`: auto-merge
  is enabled on the label (`pull_request` events), no review gate.
- **fleet** — PRs from `rzware-developer[bot]`: auto-merge is enabled only when
  `rzware-reviewer[bot]` submits an `approved` review (`pull_request_review`), and
  disabled again by a later `changes_requested`. The worker Job's review round (request
  changes → fix → push → re-review) therefore completes before anything merges. Before
  2026-09-15 this path was label-triggered too and #1478 merged on CI green eleven minutes
  after "changes requested", stranding the fix commit (#1479).

**`type: security` tasks are never auto-merged** (see `SECURITY.md`).

## `dora-metrics.yml` — nightly DORA rollup

Cron `17 4 * * *` on `kelta-small` (in-cluster, so Loki/Mimir/Alloy are reachable by
Service DNS). Runs `scripts/dora/collect.mjs`, which recomputes the four DORA numbers
from durable sources every night — nothing is incrementally tracked, so a bad run just
gets overwritten by the next one:

| Metric | Source | Definition |
|--------|--------|------------|
| Deployment frequency | `homelab-argo` git log (`chore: update Kelta images to main-<sha>` bumps by `github-actions[bot]`) | bumps per day in the trailing window |
| Lead time for changes | GitHub GraphQL (merged PRs + commit dates) joined to the bump that shipped them via the first-parent history of `main` | p50 of first-commit → bump for every PR in the window; also merge→prod |
| Change failure rate | `revert: roll back image bump (...)` (auto) and manual `revert…` commits in `homelab-argo` | rolled-back bumps ÷ bumps |
| Time to restore | Loki `{from="state-history"}` (Grafana alert state history) + Mimir `ALERTS{alertstate="firing"}` (Prometheus rules) | p50 of Alerting→Normal per alert fingerprint |

Bands follow the Google DORA report thresholds. Segments `all` / `bot` / `human` split
lead time by PR author (`rzware-developer[bot]` vs people) — deploys are shared, so only
the change-level numbers differ.

Sinks (all idempotent): Loki (`{job="dora"}` — one line per deploy/rollback/incident
with the event's own timestamp, plus a `snapshot` per window; Loki drops byte-identical
re-pushes), Mimir via Alloy OTLP (`dora_*` gauges, `job="ci/dora"`) → Grafana **EMF DORA**
(`homelab-argo/grafana/dashboard-dora.yaml`), and — when `KELTA_DORA_TOKEN` +
`KELTA_DORA_URL`/`KELTA_DORA_TENANT` are set — the tenant's `dora-deployments` /
`dora-changes` / `dora-incidents` / `dora-snapshots` collections and a **DORA** native
dashboard, created by `scripts/dora/bootstrap-kelta.mjs`. Kelta is the long-term store:
Loki and Mimir retain 30 days, DORA wants 90+.

`build-and-publish-containers.yml` additionally stamps `{job="dora", event="deploy_healthy"}`
(merge→healthy seconds) at the end of the smoke-test job via
`scripts/dora/emit-deploy-event.sh` — best-effort, never fails the deploy. Details, local
usage and the counting caveats (cancelled builds bundling PRs, false-positive
auto-rollbacks, re-apply bumps) are in `scripts/dora/README.md`.

## `release.yml` — Tagged releases (ghcr.io + GitHub Release)

Trigger: `push` of a tag matching `v*.*.*`; `workflow_dispatch` with a `dry_run` boolean
(default `true`); and `pull_request` touching `.github/workflows/release.yml` or
`.github/release/**`, which always runs as a dry run. A dry run builds every image for both
arches and generates the notes (into the run summary), but pushes nothing and creates no
Release. Publishing needs a tag ref — `workflow_dispatch` with `dry_run=false` on a branch fails
in `plan`. Runs on **GitHub-hosted** runners only (`ubuntu-latest`, `ubuntu-24.04`,
`ubuntu-24.04-arm`), never a homelab runner, and pulls only public sources. Only `GITHUB_TOKEN` is
used; the workflow default is `permissions: {}`.

| Job | Permissions | What it does |
|-----|-------------|--------------|
| `plan` | `contents: read` | Runs `node --test .github/release/lib.test.ts` (Node 24, which runs the `.ts` helpers with no build step). Resolves `version` (tag minus the `v`), `prerelease` (a `-suffix`) and `latest` (= not prerelease); a tag that matches the glob but is not SemVer (`v1.2.3.4`, `v1.2.3+build`) fails. Asserts the workflow's `IMAGES` list against two compose renders. The from-source set (`docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.jvm.yml config`): every service with a `build:` and no profile must be released, from the same Dockerfile, with every compose build arg at the same value (extra args allowed) — so a service added to the quickstart stack, or a Dockerfile switch, fails the release instead of silently shipping without it. The base file alone (`docker compose -f docker-compose.yml config`, the self-hoster quickstart): every released service must be pulled as `${REGISTRY}/<service>:…`, no default-stack service may have a `build:`, and nothing pulled from `REGISTRY` may be missing from the release (`pinDrift` in `.github/release/lib.ts`). Writes the release notes. |
| `build` | `contents: read`, `packages: write` | Matrix image × `[amd64, arm64]`, one native runner per arch (no QEMU). `docker/build-push-action` with the image's build args, OCI labels (`source`, `version`, `revision`, `licenses`) and a per-image/arch GHA cache. Publishing: pushes by digest to `ghcr.io/kelta-io/<service>`; dry run: `outputs: type=cacheonly`. |
| `merge` | `packages: write` | Publishing only. `docker buildx imagetools create` joins the two digests into `ghcr.io/kelta-io/<service>:<version>`, plus `:latest` only when `latest` is true, with `org.opencontainers.image.source` set as an index annotation so the package links to the repo. |
| `release` | `contents: write` | Publishing only, after every image is published. `gh release create <tag> --verify-tag` (`--prerelease` for a suffixed tag) with the notes; a re-run of the same tag edits the notes instead. |

**Images released** = the default quickstart stack's custom builds: `kelta-auth`,
`kelta-worker`, `kelta-gateway` from their `Dockerfile.jvm` with `docker-compose.jvm.yml`'s public
build args (`BASE_REGISTRY=docker.io/library`, `MAVEN_MIRROR=central` — the Dockerfile defaults
are the homelab Harbor/Nexus, unreachable from GitHub; every Dockerfile's args and public values,
incl. `MAVEN_DIST_URL` and `BUN_IMAGE`, are tabled in `README.md`), and `kelta-ui` with compose's
`VITE_API_BASE_URL=http://localhost:8080` plus `BASE_REGISTRY=docker.io/library` (the arg exists in
`kelta-ui/Dockerfile` for this; its default is still Harbor). The Dockerfile's
`VITE_API_BASE_URL` default is empty (same-origin), so this explicit value is what the released
image runs with. JVM, not native: a native image
bakes Netty's clock origin in at build time (kelta#1627). `kelta-ai` (profile `ai`) and
`kelta-bootstrap` (profile `seed`) are not released.

**Release notes** (`.github/release/`): commits (`--no-merges`) since the previous `v*` tag
(`git describe` from `<tag>^`), or the whole history when there is none, grouped into Features
(`feat`), Bug fixes (`fix`) and Other changes (any other type, or no conventional prefix).
`git log` reads subject **and body** (`%H%x1f%s%x1f%b%x1e`): a subject without a known type
(`feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `ci`, `build`, `chore`, `security`,
`revert`) — the `<KEY>: <title> (#n)` squash merges — takes the type of the **first** body line
matching `* type(scope)!: …` with a known type, so trailers like `Task: KLT-480` never count; the
entry text stays the subject. A `!` on the subject or a body type line, or a
`BREAKING CHANGE:`/`BREAKING-CHANGE:` footer, lists the commit (with the footer text) in a top
`## Breaking changes` section and marks it **BREAKING** in its type section. Files added under
`kelta-worker/src/main/resources/db/migration/` between the tags (`git diff --name-only
--diff-filter=A`) are listed in `## Database migrations` with a back-up/no-down-migrations
pointer to `UPGRADING.md`; the section is omitted when there are none, and a first release lists
none. Each type section is capped at 250 entries so a full-history first release stays under
GitHub's 125,000-character body limit, with a compare / history link. `release.yml`'s
`fetch-depth: 0` checkout already has the tags and history this needs.

A new ghcr.io package created by the first push may be **private**; its visibility is set
once, by hand, in the org's package settings.

### Cutting a release

1. Push the tag from `main`: `git tag vX.Y.Z && git push origin vX.Y.Z` (SemVer, `-suffix` for a
   prerelease).
2. Wait for the `Release` run on that tag to go green: every image is on
   `ghcr.io/kelta-io/<service>:X.Y.Z` and the GitHub Release exists.
3. Open a PR that runs `node .github/release/release.ts pin X.Y.Z` (no leading `v`). It rewrites
   `KELTA_VERSION=` in `.env.example` and every `${KELTA_VERSION:-X}` default in
   `docker-compose.yml`, then runs `check-pin`; a version `parseTag` rejects changes neither file.
   On that PR the `quickstart` job pulls the new images and the `upgrade` job upgrades from the
   new tag (both are triggered by those two files).

Never edit the pin by hand: `check-pin` in the `quickstart` job fails the PR if the five values
disagree.

## Upgrade test (`upgrade` in `ci.yml`) — Release → HEAD upgrade on the same volumes

A `ci.yml` job and a `quality-gate` dependency, so a red upgrade blocks the merge. Runs when the
`upgrade` path filter (`kelta-worker/src/main/resources/db/migration/**`, `docker-compose*.yml`,
`**/Dockerfile*`, `docker/cerbos/**`, `.env.example`, `.github/workflows/ci.yml`, `ci/upgrade-*`,
`ci/admin-first-sign-in.sh`) or `workflows` matches; otherwise it is `skipped`, which the gate
passes. Until KLT-576 it was its own `upgrade-test.yml` workflow outside the gate, so a red run
did not stop auto-merge (which waits only on the required "Quality Gate" check). Job `upgrade`, on
`kelta-large`, `timeout-minutes: 35`, `shell: bash` (pipefail — the verify step pipes
into `tee`). It is the path `UPGRADING.md` documents, run once per PR:

1. **Release lookup.** Checkout with `fetch-depth: 0` + `fetch-tags`; `git describe --tags
   --abbrev=0 --match 'v*.*.*' HEAD` is the newest release tag that is an ancestor of HEAD; no
   such tag fails the job. `version` = tag minus `v`.
2. **Runner image + self-test.** `docker buildx build --load` of `upgrade-runner:<project>`
   (`alpine:3.20` + bash/curl/jq, context `ci/` only), then `bash /ci/upgrade-verify.test.sh` in
   it — the verify script's stub-mode tests, before anything expensive.
3. **HEAD build first** (bake `--load` on `kelta-ci`, the `e2e` file set), so the release stack
   is never left idle waiting on a build.
4. **Release stack.** `COMPOSE_FILE=docker-compose.yml:docker-compose.ci.yml` with
   `KELTA_VERSION=<version>` in the step env (shell env beats `.env` for interpolation; the
   pull step greps `config --images` to prove the tag took). `timeout 300 pull`, `timeout 420
   up -d --wait --wait-timeout 300`, `ci/admin-first-sign-in.sh` (`KELTA_BOOTSTRAP_ADMIN_PASSWORD`
   → `ADMIN_PASSWORD`), then `ci/upgrade-seed.sh` in the runner image → `_upgrade/seed.json`.
5. **`docker compose stop`** (never `down`), the release containers' logs saved to
   `_logs/release/`, and `docker volume inspect <project>_postgres_data` to show the volume is
   still there.
6. **HEAD stack** on the same `COMPOSE_PROJECT_NAME` (`upg-<run_id>-<attempt>`, fixed for the
   job — that is what makes the volumes shared), `COMPOSE_FILE` = the `e2e` from-source set,
   `timeout 840 up -d --wait --wait-timeout 420`. kelta-worker runs Flyway on boot
   (`SPRING_FLYWAY_ENABLED=true` in compose), so every migration since the release is applied to
   real release data here.
7. **`ci/upgrade-verify.sh`** re-reads every seeded resource; its output goes to the step summary.

Every step has `timeout-minutes` and every compose/curl/wait call inside it a `timeout` or `-m`.
**Artifact** on failure: `upgrade-test-logs` — `docker compose logs --no-color` per service (every
service from `config --services`) for both the release (`_logs/release/`) and HEAD
(`_logs/head/`) containers, plus `_upgrade/seed.json`; the HEAD worker's log tail is also
printed inline (it carries the Flyway run). `down -v` and the runner image removal run always.

## `codeql.yml` — CodeQL code scanning

- Triggers: push to `main`, `pull_request` to `main`, and weekly (Monday 06:17 UTC) so new
  CodeQL queries run even when `main` is quiet.
- One `analyze` job per language (`java-kotlin`, `javascript-typescript`; `fail-fast: false`)
  on GitHub-hosted `ubuntu-latest`, each uploading under its own `category`
  (`/language:<lang>`). Results land in Security → Code scanning.
- `build-mode: none` for both. Java is extracted from source without compiling, which avoids
  building `kelta-platform` and then every service root (there is no root `pom.xml`); the repo
  has no Kotlin, the one JVM language `none` cannot cover. JS/TS only supports `none`.
- `github/codeql-action/{init,analyze}@v4`. Permissions: workflow `contents: read`; the job adds
  only `security-events: write`.
- Free on a public repository (code scanning on private repos needs GitHub Advanced
  Security). It is not a Quality Gate dependency; alerts are triaged in the Security tab,
  not suppressed in the workflow.

## `.github/dependabot.yml` — dependency update PRs

Weekly version-update PRs, labelled `dependencies`, at most 5 open per ecosystem:

| Ecosystem | Directories |
|-----------|-------------|
| `maven` | every Maven root: `kelta-platform`, `kelta-gateway`, `kelta-worker`, `kelta-auth`, `kelta-ai`, `kelta-mcp`, `kelta-test-harness` |
| `cargo` | `kelta-modules` (one `Cargo.lock` for the SDK crate and `kelta-billing`) |
| `npm` | every real lockfile: `kelta-web`, `kelta-ui`, `kelta-ui/app`, `kelta-marketing`, `e2e-tests` (the root `package-lock.json` is an empty stub and is skipped) |
| `docker` | every directory holding a `Dockerfile*`: `.github/runner`, `docker/bootstrap`, `docker/cerbos`, `kelta-{ai,auth,cli-downloads,gateway,marketing,mcp,modules,ui,web,worker}` |
| `github-actions` | `/` (`.github/workflows/`) |

Each ecosystem has one group matching `update-types: [minor, patch]`, so those arrive as one
weekly PR per ecosystem, and one `<ecosystem>-major` group. For maven, npm and docker the major
group sets `group-by: dependency-name`, so a major bump of one dependency arrives as a single PR
across every directory that uses it (before this, testcontainers 2.0 opened six PRs, one per
Maven root); GitHub Actions majors share one PR. Maven and npm majors have a 7-day
`cooldown` (`semver-major-days`) so a just-released x.0.0 is not proposed; Dependabot rejects
`semver-*-days` for docker and github-actions, so those have no cooldown. The maven entry ignores
`org.springframework.boot:*` and `org.springframework.cloud:*` entirely (platform upgrades are
planned tasks: a Spring Boot patch bump broke tenant creation, PLT-767) and allows only patch
bumps for `org.graalvm.*:*` (the polyglot/js runtime tracks the GraalVM JDK line). The npm entry has an `opentelemetry-js` group,
listed first, so every `@opentelemetry/*` package (all update types) moves in one PR: the 0.x
instrumentation packages pin the stable core they were built with. The npm entry also ignores `typescript` `>= 6.1.0` until typescript-eslint widens its `typescript <6.1.0` peer range (the 7.0 bump failed `npm ci` with ERESOLVE, kelta#2153). It also ignores `typescript` `6.0.x` until kelta-web drops `baseUrl` from its tsconfigs: TypeScript 6.0 rejects `baseUrl` with TS5101, so the 6.0.3 bump failed kelta-web `Type check` (kelta#2178). kelta-ui/app is already on 6.0.3 (its tsconfigs map `@/*` to `./src/*` without `baseUrl`); the ignore is per ecosystem entry, so it also holds back its 6.0.x patches. Playwright npm bumps (`@playwright/test`, `playwright`, `playwright-core`) are not ignored: the `e2e` job derives its `mcr.microsoft.com/playwright` runner image tag from `e2e-tests/package-lock.json`, so the browsers move with the package (kelta#1984 failed when the tag was hard-coded). A `FROM`
whose image comes from a build `ARG` (`FROM ${GRAALVM_IMAGE}`, `FROM ${BASE_REGISTRY}/...`)
cannot be resolved by Dependabot and is not updated. Dependabot PRs run the normal `ci.yml`
and are merged by a human, like any other PR. Security updates (Dependabot alerts) are a
repository setting, not part of this file.

Security update jobs also run as "Dependabot Updates" workflow runs on `main` (job definition
`"command":"security"`, or `"command":"recreate"` when refreshing an open security PR), and they
fail the run when no patched version can be written. None of the failures from 2026-12-06 to
2026-12-31 was caused by this file, and none was transient: no timeout, registry 4xx/5xx or
GitHub-side updater error was found, so there is no transient signature to match yet. The
failures recur while an alert stays open, so they are fixed in the manifests. Two error types
occurred:

- `security_update_not_possible`: a parent pins the vulnerable range. The run prints
  `"explanation": "<parent>@<version> requires <dep>@<range>"`.
- `unknown_error` with `Error processing <dep> (Dependabot::NpmAndYarn::FileUpdater::NpmNoChangeError)`
  and `No files were updated! Package manager: npm`: the vulnerable copy is placed by one of our own
  nested npm `overrides`, the locked version already satisfies that override, so npm writes no
  change. Raise the override's floor to the patched version instead.

Our own `overrides` count as parent pins: an override written to fix one alert stops Dependabot
fixing the next one on the same package. That is how PLT-954's `^11.0.1` / `^14.0.6` overrides
caused the minimatch and glob failures of 2026-12-24..31 (PLT-1120). When an override is added,
its floor is the patched version and it needs raising when a newer advisory lands.
package.json cannot hold a comment, so the overrides are listed here:

- `kelta-marketing/package.json` (PLT-1111): `css-what` `^8.1.0` and `domutils` `^4.1.0` (astro
  7.4.12 pulls in css-what `^7.0.0` and domutils `^3.2.2` through css-select 6.0.0 / svgo), and
  `postcss-selector-parser` `^6.1.6` (@tailwindcss/typography 0.5.20 pins `6.0.10` exactly).
  Drop an override once astro or @tailwindcss/typography requires the patched version itself.
- `kelta-ui/app/package.json` (PLT-1120): nested `@tailwindcss/typography` →
  `postcss-selector-parser` `^6.1.6` (the same exact pin as kelta-marketing; PLT-1111 fixed only
  that directory), `workbox-build` → `glob` `^15.0.14` (glob `< 15.0.14` is vulnerable; PLT-954
  had moved it from workbox-build's own `^11.0.1` to `^14.0.6` because glob 11 matches nothing on
  minimatch 11; the PWA build still precaches the same 92 entries on glob 15), and
  `@typescript-eslint/typescript-estree` → `minimatch` `^11.0.25`. Its lockfile also moved
  es-toolkit 1.45.0 → 1.54.0 (GHSA-mc5p-3gj7-h877, published while PLT-1120 was open; recharts'
  `^1.39.3` already allows the fix, so no override).
- `kelta-web/package.json` (PLT-1120): nested `@microsoft/api-extractor` and
  `@typescript-eslint/typescript-estree` → `minimatch` `^11.0.25` (minimatch `11.0.0`–`11.0.24` is
  vulnerable; the PLT-954 floor `^11.0.1` had locked 11.0.8).
- `kelta-modules` uses `jsonwebtoken` 12, the first line on `rsa` 0.10 (rsa 0.9.10 was vulnerable,
  and jsonwebtoken 11.1 required `rsa ^0.9.6`) (PLT-1111).

No `ignore` is used for a security alert: every failure so far had a patched version reachable
through an override, and an `ignore` would only hide the alert. If one ever has none (the patch
needs a major the parent cannot take), an `ignore` is acceptable only with a comment naming the
GHSA/CVE id and the release or task that lifts it. Per-run evidence:
`docs/ci/dependabot-failures-2026-12.md` (PLT-1090, PLT-1102, PLT-1111, PLT-1120).

## Other workflows

- `build-runner-image.yml` — builds the self-hosted CI runner image.
- `dora-metrics.yml` — see above.
- `scripts/ci/README.md` — runner + shared CI DB
  (`kelta-ci-db`, schema-isolated per run) notes. `checkout-db.sh` claims the schema;
  `release-db.sh` drops it **and** the run's `app_<schema>` role — `KeltaStack` provisions a
  per-run `NOBYPASSRLS` application role (`KeltaStack.provisionApplicationRole`) that
  scenarios connect as to observe row-level security, and it holds grants that block
  `DROP ROLE` until `DROP OWNED BY` clears them.

## Container registry & deploy

- Registry: `harbor.rzware.com/emf/emf-<service>` (homelab deploy). Public tagged releases go
  to `ghcr.io/kelta-io/<service>` instead — see `release.yml` above.
- Manifests: `homelab-argo` (kustomize), synced by **ArgoCD** to the local K8s cluster,
  namespace **`emf`** — in-cluster service DNS is `emf-<service>.emf.svc.cluster.local`
  (`emf-gateway`, `emf-ui`, `emf-auth`, `emf-ai`, `emf-mcp`, `emf-cli-downloads`,
  `emf-marketing`). There is no `kelta` namespace; the workflow's `ns` detection step probes
  for one and falls through to `emf`. Every manifest is hand-authored over there except the
  marketing site's, which is generated from this repo (see below).
- Ingress is **Traefik v3** behind a MetalLB VIP, not ingress-nginx: `ingressClassName: nginx`
  selects nothing and `nginx.ingress.kubernetes.io/*` annotations are no-ops. Traefik's
  `websecure` entrypoint terminates TLS for every router and already holds a Let's Encrypt
  wildcard for `*.kelta.io`/`kelta.io`, so a `*.kelta.io` host needs no per-host certificate;
  the cluster's ClusterIssuer (`letsencrypt-http01`, used for tenant custom domains — see
  `CustomDomainProvisioner`) is for domains the wildcard does not cover.
- **Schema gate.** `emf/worker-migrate-job.yaml` is an ArgoCD `PreSync` hook with
  `backoffLimit: 0`, so the sync halts before any Deployment is touched if it fails. It runs, in
  order: Flyway migrations → `SystemCollectionSeeder` (`@Order(5)`) → `SchemaBootstrapRunner`
  (`@Order(10)`, applies every active collection's DDL) → `MigrateShutdownRunner`
  (`@Order(MAX_VALUE)`, `System.exit(0)`). A schema failure throws before that exit, so the Job
  exits non-zero and workers never roll out against an incomplete schema. Worker pods themselves
  run no Flyway and no collection DDL.
- Compose file layout (KLT-460): `docker-compose.yml` = the pinned release, pulled from ghcr
  (`KELTA_VERSION`, no `build:` on any default-stack service); `docker-compose.build.yml` = HEAD
  (native `build:` stanzas for the four released services plus source-only `kelta-ai` /
  `kelta-bootstrap`, `image: !reset null` so builds keep compose's `<project>-<service>` names);
  the base file still names `kelta-ai:local` / `kelta-bootstrap:local` (never published) because
  `docker buildx bake` loads every service, profiled or not, and rejects one with neither
  `image:` nor `build:` — the quickstart job's cerbos bake failed on exactly that;
  `docker-compose.jvm.yml` = JVM Dockerfiles + public build sources on top of the build file. Every
  `make up*` target uses the build file. CI overrides: `docker-compose.ci.yml` (no fixed host
  ports or container names, CI CORS, CI-only cerbos image — builds no Kelta service) and
  `docker-compose.ci-build.yml` (JVM Dockerfiles with the Harbor/Nexus defaults, UI rebuilt for
  `http://kelta-gateway:8080`; e2e only, layered after the build file).

## Rust external modules (kelta-modules)

The `kelta-modules/Cargo.toml` workspace (`sdk-rust/` = crate `kelta-module`, `billing/` =
`kelta-billing`) is built apart from the platform reactor. `kelta-modules/rust-toolchain.toml` pins
the toolchain (rustfmt + clippy); `kelta-modules/Dockerfile` (root build context,
`Dockerfile.dockerignore` allowlists `kelta-modules/` minus `target/`) has two
targets that each build the dependency graph against stub sources first, so a source-only change
reuses the cached dependency layer:

- `check` — `cargo fmt --check`, `clippy -D warnings`, `cargo test`. CI's `test-rust-modules`
  and Build and Deploy's `build-and-push-modules` build it.
- `runtime` (default) — `kelta-billing` as one static `x86_64-unknown-linux-musl` binary on
  `gcr.io/distroless/static-debian12:nonroot` (no shell; ~8.5 MB image). Probes use
  `GET /.well-known/kelta-module.json`, the one unauthenticated endpoint.

Local: `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings` in
`kelta-modules/` (rustup installs the pinned toolchain), or `docker build -f kelta-modules/Dockerfile
--target check .` from the repo root. The harness image: `docker build -f kelta-modules/Dockerfile
-t kelta-billing-harness .`.

**Registry and deploy.** Images go to the Harbor project **`kelta-modules`**, not `emf`: CI pushes
with a robot scoped to that project (repo secrets `HARBOR_MODULES_USERNAME` /
`HARBOR_MODULES_PASSWORD`; the platform's `HARBOR_*` robot is project-level on `emf` and cannot
push there), and the module's namespace pulls with its own pull-only robot, so a module pod can
never pull the platform's images. homelab-argo's `kelta-billing/` app holds the namespace,
Deployment, Service, pull secret and NetworkPolicies — ingress only from the emf worker pods,
egress only DNS, the gateway and public HTTPS (Stripe), never the worker (`concerns.md` → External
modules). The worker reaches it at `kelta-billing.kelta-billing.svc.cluster.local`, which
`KELTA_MODULE_ALLOWED_HOSTS` in `emf/worker-configmap.yaml` lists. Deploying the image installs the
module on no tenant.

## Marketing site (kelta-marketing)

The Astro site at **kelta.io / www.kelta.io**. Built and shipped like any other image
(`emf-marketing`), with two things no other service does:

- **Its k8s manifests are generated, not hand-maintained.**
  `kelta-marketing/k8s/deployment.yaml` (Deployment + Service + Ingress) is the source of
  truth in *this* repo; the `deploy` job checks the repo out beside `homelab-argo`, copies
  the file to `homelab-argo/emf/kelta-marketing.yaml`, registers it once via
  `kustomize edit add resource`, and re-renders the overlay (`kustomize build emf/`) before
  any commit — a broken overlay fails the step instead of pushing an unappliable manifest.
  The copy is unconditional, so an edit made directly in `homelab-argo` is overwritten on the
  next deploy: **change the manifest here.** The image tag in the file stays `:latest`; the
  same job's `kustomize edit set image emf-marketing` pins `main-<sha>` like every other image.
  Every other service's manifests are still authored in `homelab-argo` by hand.
- **Its cluster contract is written blind, so it is pinned by tests.** Nothing in this repo
  applies the manifest, so a wrong namespace, workload name, ingress class or ClusterIssuer is
  invisible until the site 404s. KLT-268 got all four wrong and the objects were never created
  at all; `kelta-marketing/test/marketing-site.test.ts` now asserts namespace `emf`,
  `emf-marketing` names, no `ingressClassName`/nginx annotations (the controller is Traefik)
  and no `cert-manager.io/cluster-issuer` (the `*.kelta.io` wildcard already covers both
  hosts). The manifest header explains each. See `concerns.md`.

- **Its Docker context is the repo root, trimmed by `Dockerfile.dockerignore`.** The docs
  engine (`src/content.config.ts`) reads `../docs/authoring/*.md` and
  `../kelta-web/packages/cli/{COMMANDS,AGENTS}.md` in place, so the image must be built from
  the repo root like every other service. BuildKit honours the `Dockerfile.dockerignore`
  beside the Dockerfile, which allowlists only `kelta-marketing/`, `docs/authoring/` and the
  two CLI files — the other eight root-context images are untouched, and there is still no
  root `.dockerignore`. The `marketing` path filter therefore also matches `docs/authoring/**`
  and the two CLI md files, so a doc edit redeploys the site. `npm run build` runs Pagefind in
  `postbuild` (`@pagefind/linux-x64` is musl-static, so the alpine build stage is fine) —
  which also means **never regenerate `kelta-marketing/package-lock.json` on macOS**: pagefind
  ships platform optional deps and a mac-generated lock drops the linux one, breaking `npm ci`
  in CI (regenerate in a `node:22` container with the repo mounted).
- **`/waitlist` capture is a build arg whose Dockerfile default is the production endpoint.**
  The Dockerfile declares `ARG PUBLIC_WAITLIST_ENDPOINT=https://api.kelta.io/rzware/api/kelta-waitlist`
  (exported as `ENV` for `npm run build`); Astro inlines it at build time. `build-and-push`
  passes no override (its `build-args` carry only `CLI_VERSION`/`GIT_SHA`), so the shipped page
  renders a form that POSTs JSON:API `{"data":{"type":"<collection>","attributes":{"email","source"}}}`
  there, with `type` taken from the URL's last path segment, a honeypot field, and a privacy line
  under the form (KLT-597). The target must be a Kelta collection whose Guest profile may create
  records, and the gateway's `CORS_ALLOWED_ORIGIN_PATTERN` (`SecurityConfig`) must admit
  `https://kelta.io` unless the endpoint is same-origin. Building with an empty value (what
  `test-marketing`'s `npm run build` does, having no env) renders a "hosted early access is not
  open yet" page with no form that points at GitHub releases (KLT-482 — the old `mailto:` form
  bounced, kelta.io has no MX).

Smoke (`smoke-test`, only when `marketing == 'true'`) hits the in-cluster Service, so it
depends on neither public DNS nor the cert: within one ≤5 min budget it waits for the
Deployment to exist (ArgoCD syncs asynchronously) and for `/` to answer 200, then asserts
`/pricing` is **404**. It then **waits for ArgoCD to point the Deployment at this run's
`main-<sha>` tag and for that rollout to complete** before asserting `/docs/`,
`/docs/reference/jsonapi/` and `/pagefind/pagefind-entry.json` are 200 — those probe content
only the new image has, while "`/` is 200" is satisfied by the old pods the Service still fronts
during the async sync. Run 35576779660 skipped that gate, 404'd against the previous image, and
the auto-rollback reverted a healthy bump of **every** service (the rollback reverts the whole
commit). `docs-engine.test.ts` pins the gate's position ahead of the probes. A Deployment that never appears **fails** the job — it used to emit a
`::warning::` and `exit 0`, which is why a manifest that created nothing reported green for a
day (PLT-278). nginx deliberately has no SPA fallback
(`try_files … =404` + `error_page 404 /404.html`) — with one, a removed route answers 200
with the home page and "not published" stops being observable. The post-deploy `e2e-test`
job additionally runs `tests/marketing/marketing-site.spec.ts` against the public hosts; it
self-skips unless `E2E_MARKETING_URL` is set, which only that job does.

Unlike smoke-test, that spec hits `https://kelta.io`/`https://www.kelta.io` directly, so
it *does* depend on public DNS/ingress/cert-manager having converged — a just-synced
ArgoCD deploy doesn't guarantee that the instant the job starts. `e2e-test`'s "Wait for
public DNS to serve the marketing site" step (right before "Run E2E tests", same shape as
"Wait for the worker to serve data" above it) polls both hosts for HTTP 200 for up to ~5
min and fails the job with `::error::` — not a silent skip — if they never come up, so a
genuine DNS/ingress outage still fails CI instead of racing straight into a Playwright DNS
error (PLT-272). The runner is in-cluster, so it resolves through CoreDNS: **both** the
split-horizon and the public records have to be right — see `concerns.md` → "kelta.io
apex/www/downloads SERVFAIL'd from inside the cluster" for the CoreDNS `hosts`/`fallthrough`
bug that broke split-horizon resolution (fixed by homelab-argo PR #312, re-verified live
2026-09-22). `HTTP 000` there is always DNS, never TLS (`curl -k` ignores certificates, and
an unrouted host answers 404 from Traefik's default backend). It runs unconditionally rather than gated on `marketing == 'true'`: the
marketing Playwright spec itself always runs when `E2E_MARKETING_URL` is set, regardless of
whether this run rebuilt the marketing image, and `e2e-test` doesn't otherwise depend on the
`changes` job.

The site builds Tailwind v4 through `@tailwindcss/vite` (`astro.config.mjs` → `vite.plugins`),
with the theme in `src/styles/global.css` `@theme`; there is no Astro Tailwind integration and no
`overrides` pin.

## CLI downloads image (kelta-cli-downloads)

The `cli-downloads` matrix entry builds `kelta-cli-downloads/Dockerfile`: a node stage
builds `@kelta/sdk`, a bun stage (pinned `oven/bun:1.2.19`) cross-compiles the kelta CLI
for all five targets with `--define` build identity (version `1.0.<run_number>`, git sha,
target), and nginx serves `/cli/manifest.json`, `/cli/latest.txt`,
`/cli/releases/<version>/…` (+ `SHA256SUMS`), and the install scripts. The deploy job bumps
`emf-cli-downloads` like any service; the smoke job (runner is in-cluster) curls the
Service, asserts the manifest version equals this run's, downloads the linux binary, and
executes `kelta version` — warning-skipping only while the homelab-argo manifests don't
exist yet. Ingress/Service/Deployment live in homelab-argo (`downloads.kelta.io`).

**Smoke waits for ArgoCD (do not revert to a one-shot check).** ArgoCD applies the image
bump asynchronously, so `kubectl rollout status` returns immediately against the still-old
ReplicaSet and a single version check races the sync — a stale-version false failure that
auto-rollback then turns into a needless revert of a good deploy (happened repeatedly:
runs 31110044147, 31116131086, 31276755616). The step now **polls `/cli/manifest.json`
until it reports `1.0.<run_number>` (≤5 min)** before asserting, and runs **only when
`cli_downloads == 'true'`** (the image is only rebuilt then; the old `|| workflows == 'true'`
ran the strict `EXPECT == run_number` check on runs where the image was not rebuilt, so it
could never match).

**Two keys, and they can disagree.** The served version is `1.0.<run_number>` (baked in at
build time) but the rollout is triggered by the image tag `main-<short-sha>`. A rebuild at an
already-deployed commit — `workflow_dispatch` with `force_build_all=true`, or a re-run —
pushes an identical tag, so ArgoCD applies nothing, the pod keeps serving the version from the
run that first built that tag, and `EXPECT` can never arrive. The step compares the running tag
to the pushed tag before polling and asserts against the **served** version when they match
(run 31510066633 is the case that proved it). Do not reintroduce a bare
`1.0.<run_number>` assertion.

**The manifest poll is not proof that the old pod is gone.** The poll breaks on the *first*
response reporting `EXPECT`, which can be the first request that happened to reach the new pod,
and `kubectl rollout status` returns while a terminating old pod can still sit in the Service
endpoints. The old pod only has the previous version's `/cli/releases/<version>/` directory, so
the binary download 404'd and auto-rollback reverted a healthy bump (run 38177710973,
`curl: (22) The requested URL returned error: 404 Not Found`, homelab-argo `dfbd6ed` reverted;
the next run passed unchanged). After `rollout status` the step now **waits (≤120 s) until every
pod behind the Deployment's own `spec.selector.matchLabels` runs the pushed tag and none has a
`deletionTimestamp`**, failing with `::error::` naming the leftover pods, and the `/health` check
and binary download (both branches) are **retried up to 5 times, 5 s apart, still with `curl -f`**
— a real 404 fails after the last attempt. The marketing step's Phase 3 docs probes carry the
same old-pod wait. Worst-case caps for the cli-downloads step sum to ~11 min, so the smoke-test
job's `timeout-minutes` is 15.
