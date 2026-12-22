# Failed PR CI runs, 2026-12-08..2026-12-22 (PLT-1106)

All 4 failed `pull_request` runs of `ci.yml` in the window are classified below. One cause was in the
repo (cross-spawn advisories in `kelta-web/package-lock.json`), and main already fixed it on 2026-12-13.
The eslint conflicting-peer error does not reproduce on main, so this change touches no
`package.json` or lockfile.

## Window and source

- **Window:** 2026-12-08T00:00Z .. 2026-12-22T01:20Z, the 14 days before this PR. ci-health
  (2026-12-21T12:20Z) counted 4 failed of 27 kelta PR CI runs (14.8 %). These are the same 4 runs.
- **Run ids:** `ci-log.sh emf runs --workflow ci.yml --failed --limit 50`, keeping rows whose event
  is `pull_request` and whose created-at falls in the window. All 50 rows are `pull_request`. The
  newest run before the window is 47704379251 (2026-12-06).
- **Errors:** `ci-log.sh emf <run-id> --failed --grep 'error|Error|ERR!|FAIL' --tail 200` for each run,
  plus `--grep 'group\]Run|##\[error\]'` to find the step that held each job's first `##[error]`.
  `ci-log.sh` prints `UNKNOWN STEP` for every line, so each step name below comes from matching that
  step's `run:` command to `.github/workflows/ci.yml`. All 4 logs could be read.

## Classes

- **pr**: the PR's own change broke the run. The error does not appear on main or on unrelated PRs.
- **repo**: the same error appears on main or across unrelated PRs.
- **infra**: runner, network or registry.

## Runs

| Run | PR/branch | Job | Step | First error line | Class | Fixed here? |
|-----|-----------|-----|------|------------------|-------|-------------|
| [50521347501](https://github.com/kelta-io/kelta/actions/runs/50521347501) | `dependabot/maven/kelta-ai/maven-minor-patch-db30c9b527` (2026-12-19) | Test worker; Quality Gate failed on `test-java`. Also failing: Dependency Audit (Java), E2E Tests (shards 1–3), MCP Replay Call Count | Test worker: "Test ${{ matrix.service }}" (`mvn verify -f kelta-worker/pom.xml -B`). Dependency Audit (Java): "Audit shipped Java dependencies". E2E / MCP Replay: "Build service images (JVM, persistent builder cache)" | `Non-resolvable import POM: The following artifacts could not be resolved: software.amazon.awssdk:bom:pom:2.61.4 (absent): software.amazon.awssdk:bom:pom:2.61.4 was not found in https://nexus.rzware.com/repository/maven-public/` | infra | n/a. On 2026-12-22, `curl -w '%{http_code}'` returned `200` for `bom-2.61.4.pom` on both repo1.maven.org and the Nexus `maven-public` proxy. The artifact was missing from the proxy only when the run happened. No later CI run on this branch. |
| [48799065110](https://github.com/kelta-io/kelta/actions/runs/48799065110) | `dependabot/npm_and_yarn/kelta-web/multi-0e32ea5b87` (2026-12-11, "Bump glob and eslint in /kelta-web") | Test Frontend; Quality Gate failed on `test-frontend`. Also failing: E2E Tests (shards 1–3), MCP Replay Call Count, Template Install Check | Test Frontend: "Install dependencies". E2E: "Build kelta CLI (agent-authoring benchmark + MCP smoke drive it)". MCP Replay: "Build kelta CLI (its \`mcp serve\` is the bridge the replay drives)". Template Install Check: "Build kelta CLI (the templates' install.sh drive it)" | `npm error ERESOLVE could not resolve` → `Found: eslint@10.16.0` (`dev eslint@"^10.16.0" from the root project`) → `Conflicting peer dependency: eslint@9.39.5` (`peer eslint@"^3 \|\| … \|\| ^9.7" from eslint-plugin-react@7.37.5`) | pr | No change needed: the error does not reproduce on main (see below). The PR's diff is `kelta-web/package.json` `"eslint": "^8.57.0"` → `"^10.16.0"`, and eslint-plugin-react 7.37.5 (still the latest release) peers on eslint ≤ 9. Main took eslint 9.39.5 and dropped `glob` instead (#2214, 7e8af89, 2026-12-12). No later CI run on this branch. |
| [48452950348](https://github.com/kelta-io/kelta/actions/runs/48452950348) | `autopilot/plt-1056` (2026-12-10) | Dependency Audit (npm); Quality Gate failed on `dependency-audit` | "Audit production dependencies" (`node ci/dependency-audit.mjs`) | `kelta-web: 3 high/critical (baseline 0)` → `NEW GHSA-ghv9-86vm-4v8m critical \| cross-spawn` (+ GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) | repo | No, main already fixed it: cross-spawn 7.0.6 → 7.1.2 in `kelta-web/package-lock.json` (#2202 / #2206, 2026-12-13). The PR's diff (`ci.yml`, `ci/bake-image-tags.test.ts`, docs) does not touch `kelta-web`, and its merge base had cross-spawn 7.0.6. |
| [48449867724](https://github.com/kelta-io/kelta/actions/runs/48449867724) | `autopilot/plt-1056` (2026-12-10) | Dependency Audit (npm); Quality Gate failed on `dependency-audit` | "Audit production dependencies" (`node ci/dependency-audit.mjs`) | `kelta-web: 3 high/critical (baseline 0)` → `NEW GHSA-ghv9-86vm-4v8m critical \| cross-spawn` (+ GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) | repo | No, main already fixed it (same cause and fix as 48452950348). |

Totals: pr 1, repo 2 (one cause), infra 1.

## The eslint conflicting-peer error does not reproduce on main

Ran on main at 49af708 (Node v24.24.0, npm 11.21.3), in `kelta-web/`:

```
$ npm ci --no-audit --no-fund
npm warn deprecated eslint@9.39.5: This version is no longer supported. Please see https://eslint.org/version-support for other options.

added 658 packages in 8s
exit=0
$ npm run build
exit=0
```

`npm view eslint-plugin-react version peerDependencies` →
`version = '7.37.5'`, `peerDependencies = { eslint: '^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9.7' }`.
Main pins `"eslint": "^9.39.5"`, which is inside that range. The conflict only appears with the
eslint 10 bump in that PR's own diff, so `package.json` and `package-lock.json` stay unchanged.

## Repo-class causes not fixed in this PR

- cross-spawn GHSA-ghv9-86vm-4v8m / GHSA-m6qr-m48x-3xhh / GHSA-w3gc-668g-rf8f in `kelta-web`: no
  change needed. Main fixed it before this PR (cross-spawn 7.1.2 in both `kelta-web` and
  `kelta-ui/app` lockfiles). On main, `node ci/dependency-audit.mjs` prints
  `kelta-web: 0 high/critical (baseline 0)` … `OK: no new high/critical advisories in production dependencies.`
