All 7 failed Dependabot update runs on `main` in 2026-12-02..2026-12-16 were external: none was caused by `.github/dependabot.yml`, so this change edits only this document.

# Dependabot update failures, 2026-12 (PLT-1090)

ci-health (2026-12-16T12:20:03Z, window 2026-12-02..2026-12-16) counted 8 failed runs on the
default branch, 7 of them the "Dependabot Updates" workflow, failing step
"Dependabot / Run Dependabot". This file classifies each of the 7.

Source: `ci-log.sh emf runs --failed --workflow 'Dependabot Updates' --limit 50` (run ids),
then `ci-log.sh emf <run-id> --failed` for each run (job definition and error lines quoted below).

## Classes

- **config**: caused by `.github/dependabot.yml` itself (a directory that no longer exists, an
  ecosystem entry without a manifest, a private registry without credentials, an `ignore` or
  group the updater rejects). Fixed in `.github/dependabot.yml`.
- **external**: caused by something outside `.github/dependabot.yml` (registry or GitHub service
  errors, or, as here, the dependency graph of a manifest).

## Runs

Every run is a **security** update job (`"command":"security"`, `"security-updates-only":true`
in the job definition), opened by Dependabot because a security alert is open, not a weekly
version-update job. Each ended with the updater error `security_update_not_possible`: a patched
version exists, but the package that pulls the vulnerable one in pins a range the patched
version is outside, so no update could be written.

| Run id | Date (UTC) | Ecosystem / directory | Dependency | Quoted error line | Class |
|--------|------------|-----------------------|------------|-------------------|-------|
| [49018393660](https://github.com/kelta-io/kelta/actions/runs/49018393660) | 2026-12-12 19:48 | npm `/kelta-marketing` | css-what 7.0.0 | `"explanation": "astro@7.4.12 requires css-what@^7.0.0 via a transitive dependency on css-select@6.0.0"` (`security_update_not_possible`, latest-resolvable 7.0.0, lowest-non-vulnerable 8.1.0) | external |
| [48862142263](https://github.com/kelta-io/kelta/actions/runs/48862142263) | 2026-12-11 19:48 | cargo `/kelta-modules` | rsa 0.9.10 | `security_update_not_possible` — `"latest-resolvable-version": "0.9.10"`, `"lowest-non-vulnerable-version": "0.10.0"`, `"conflicting-dependencies": []` | external |
| [48862141544](https://github.com/kelta-io/kelta/actions/runs/48862141544) | 2026-12-11 19:48 | npm `/kelta-marketing` | css-what 7.0.0 | `"explanation": "astro@7.4.12 requires css-what@^7.0.0 via a transitive dependency on css-select@6.0.0"` (`security_update_not_possible`, latest-resolvable 7.0.0, lowest-non-vulnerable 8.1.0) | external |
| [48798866589](https://github.com/kelta-io/kelta/actions/runs/48798866589) | 2026-12-11 14:06 | npm `/kelta-marketing` | postcss-selector-parser 6.0.10 | `"explanation": "@tailwindcss/typography@0.5.20 requires postcss-selector-parser@6.0.10"` (`security_update_not_possible`, latest-resolvable 6.0.10, lowest-non-vulnerable 6.1.5) | external |
| [48798864074](https://github.com/kelta-io/kelta/actions/runs/48798864074) | 2026-12-11 14:06 | cargo `/kelta-modules` | rsa 0.9.10 | `security_update_not_possible` — `"latest-resolvable-version": "0.9.10"`, `"lowest-non-vulnerable-version": "0.10.0"`, `"conflicting-dependencies": []` | external |
| [48798863769](https://github.com/kelta-io/kelta/actions/runs/48798863769) | 2026-12-11 14:06 | npm `/kelta-marketing` | css-what 7.0.0 | `"explanation": "astro@7.4.12 requires css-what@^7.0.0 via a transitive dependency on css-select@6.0.0"` (`security_update_not_possible`, latest-resolvable 7.0.0, lowest-non-vulnerable 8.1.0) | external |
| [47667907402](https://github.com/kelta-io/kelta/actions/runs/47667907402) | 2026-12-06 15:35 | cargo `/kelta-modules` | rsa 0.9.10 | `security_update_not_possible` — `"latest-resolvable-version": "0.9.10"`, `"lowest-non-vulnerable-version": "0.10.0"`, `"conflicting-dependencies": []` | external |

Every run then logs `Dependabot encountered '1' error(s) during execution` and
`##[error]Dependabot encountered an error performing the update`, which is what fails the step.

The previous failure, run 46757102334 (2026-12-01 22:11), is outside the window and not counted.

## Grouped by cause

1. **css-what in `/kelta-marketing`** (runs 49018393660, 48862141544, 48798863769). The
   lockfile has css-what 7.0.0; the fix is 8.1.0. astro 7.4.12 (the version in
   `kelta-marketing/package-lock.json`) requires `css-what@^7.0.0` through css-select 6.0.0 and
   svgo 4.1.0, so npm could only reach 8.x by downgrading astro to 5.15.9, which Dependabot
   refuses.
2. **postcss-selector-parser in `/kelta-marketing`** (run 48798866589). @tailwindcss/typography
   0.5.20 pins `postcss-selector-parser@6.0.10` exactly (nested at
   `node_modules/@tailwindcss/typography/node_modules/postcss-selector-parser` in the lockfile);
   the fix is 6.1.5.
3. **rsa in `/kelta-modules`** (runs 48862142263, 48798864074, 47667907402). `rsa` 0.9.10 is a
   transitive dependency of `jsonwebtoken` 11.1.0 (`kelta-modules/Cargo.lock`); the fix is 0.10.0,
   a 0.x minor bump, which Cargo semver treats as breaking, so it is outside the `0.9` range
   `jsonwebtoken` resolves `rsa` in and the updater stops at 0.9.10 (latest-resolvable). The
   Cargo updater lists no `conflicting-dependencies` (the field is `[]`).

Why none of these is `config`: the jobs ran against directories that exist with manifests
(`kelta-marketing/package.json` + lockfile, `kelta-modules/Cargo.toml` + `Cargo.lock`), fetched
every file, reached the registries (every proxied request in the logs answered 200, 204 or 304; no 4xx or 5xx), and failed
in the resolver, on the dependency graph. No `ignore`, group or cooldown in
`.github/dependabot.yml` names astro, @tailwindcss/typography, css-what,
postcss-selector-parser, jsonwebtoken or rsa, so no config line stands between the updater and
a fix. Every other "Dependabot Updates" run in the window succeeded, including the weekly
version-update runs for the same directories.

Silencing these with an `ignore` entry is not a fix: it would hide open security alerts.

## What was done

Nothing in `.github/dependabot.yml` (no config-class failure). The security update jobs re-run
while the alerts stay open, so these failures recur until the manifests change. Follow-ups,
outside this task's scope (`touches` is `.github/dependabot.yml` only):

- `kelta-marketing/package.json`: an npm `overrides` entry pinning `css-what` to `^8.1.0` and
  `postcss-selector-parser` to `^6.1.5`, verified with the marketing build, or an astro /
  @tailwindcss/typography release that widens the range.
- `kelta-modules`: wait for a `jsonwebtoken` release on `rsa` 0.10, or dismiss the rsa alert with
  a reason if the vulnerable code path is not reachable from kelta-billing / the SDK.

Observation, not a failure in the window: the npm entry lists `/kelta-ui`, which has a
`package-lock.json` but no `package.json` (the app is `/kelta-ui/app`). The npm version-update
runs in the window still succeeded, so it is not one of the 7 failures and is left unchanged here.

# Window 2026-12-10..2026-12-24 (PLT-1111)

ci-health (2026-12-24T12:20Z, window 2026-12-10..2026-12-24) counted 9 failed runs of 84 on
`main`, 8 of them "Dependabot Updates" (of 31), step `Dependabot / Run Dependabot`. This section
classifies those 8 and records the in-repo fix for each.

Source: `ci-log.sh emf runs --workflow 'Dependabot Updates' --failed --limit 30`, keeping `main`
runs created 2026-12-10..2026-12-24, then `ci-log.sh emf <run-id> --failed` (with `--grep` /
`--tail`) for each run. Classes: **config** (caused by `.github/dependabot.yml`), **dependency**
(the resolver cannot reach a patched version; the earlier section's "external"), **infra**
(GitHub outage or timeout).

Every run is a security update job (`"command":"security"`) and ended in
`security_update_not_possible`; no run was a `version-update` job, a timeout or a registry error.

| Run id | Date (UTC) | Command | Ecosystem / directory | Dependency (locked → lowest non-vulnerable) | Quoted error line | Class |
|--------|------------|---------|-----------------------|---------------------------------------------|-------------------|-------|
| [51507983005](https://github.com/kelta-io/kelta/actions/runs/51507983005) | 2026-12-24 04:19 | `security` | npm `/kelta-marketing` | postcss-selector-parser 6.0.10 → 6.1.6 | `"explanation": "@tailwindcss/typography@0.5.20 requires postcss-selector-parser@6.0.10"` | dependency |
| [51403158226](https://github.com/kelta-io/kelta/actions/runs/51403158226) | 2026-12-23 18:10 | `security` | npm `/kelta-marketing` | domutils 3.2.2 → 4.1.0 | `"explanation": "astro@7.4.12 requires domutils@^3.2.2 via a transitive dependency on css-select@6.0.0"` | dependency |
| [49018393660](https://github.com/kelta-io/kelta/actions/runs/49018393660) | 2026-12-12 19:48 | `security` | npm `/kelta-marketing` | css-what 7.0.0 → 8.1.0 | `"explanation": "astro@7.4.12 requires css-what@^7.0.0 via a transitive dependency on css-select@6.0.0"` | dependency |
| [48862142263](https://github.com/kelta-io/kelta/actions/runs/48862142263) | 2026-12-11 19:48 | `security` | cargo `/kelta-modules` | rsa 0.9.10 → 0.10.0 | `security_update_not_possible` — `"latest-resolvable-version": "0.9.10"`, `"lowest-non-vulnerable-version": "0.10.0"` | dependency |
| [48862141544](https://github.com/kelta-io/kelta/actions/runs/48862141544) | 2026-12-11 19:48 | `security` | npm `/kelta-marketing` | css-what 7.0.0 → 8.1.0 | `"explanation": "astro@7.4.12 requires css-what@^7.0.0 via a transitive dependency on css-select@6.0.0"` | dependency |
| [48798866589](https://github.com/kelta-io/kelta/actions/runs/48798866589) | 2026-12-11 14:06 | `security` | npm `/kelta-marketing` | postcss-selector-parser 6.0.10 → 6.1.5 | `"explanation": "@tailwindcss/typography@0.5.20 requires postcss-selector-parser@6.0.10"` | dependency |
| [48798864074](https://github.com/kelta-io/kelta/actions/runs/48798864074) | 2026-12-11 14:06 | `security` | cargo `/kelta-modules` | rsa 0.9.10 → 0.10.0 | `security_update_not_possible` — `"latest-resolvable-version": "0.9.10"`, `"lowest-non-vulnerable-version": "0.10.0"` | dependency |
| [48798863769](https://github.com/kelta-io/kelta/actions/runs/48798863769) | 2026-12-11 14:06 | `security` | npm `/kelta-marketing` | css-what 7.0.0 → 8.1.0 | `"explanation": "astro@7.4.12 requires css-what@^7.0.0 via a transitive dependency on css-select@6.0.0"` | dependency |

The two newest runs (since 2026-12-23T18:10Z) brought two changes: a new alert, domutils
3.2.2 (also pulled in by css-select 6.0.0 under astro and svgo; patched 4.1.0), and a raised
patched version for postcss-selector-parser (6.1.6, was 6.1.5). Each run then logs
`##[error]Dependabot encountered an error performing the update`.

No row is `config`: every job fetched its manifests and reached the registries, and no
`ignore`, group or cooldown names any of these packages. `.github/dependabot.yml` is unchanged.

## What was done (PLT-1111)

- **`/kelta-marketing`** (runs 51507983005, 51403158226, 49018393660, 48862141544,
  48798866589, 48798863769): `kelta-marketing/package.json` gained npm `overrides`
  `"css-what": "^8.1.0"`, `"domutils": "^4.1.0"` and `"postcss-selector-parser": "^6.1.6"`. The
  lockfile now resolves css-what 8.1.0, domutils 4.1.2 and postcss-selector-parser 6.1.6. astro,
  @tailwindcss/typography and every other direct version are unchanged. `npm ci && npm run build`
  passes (104 pages indexed by pagefind) and `npm test` passes (92 tests).
- **`/kelta-modules`** (runs 48862142263, 48798864074): `jsonwebtoken` 12.0.0 (2026-11-13)
  requires `rsa ^0.10`. The workspace dependency moved from `11.1` to `12.0`, and `cargo update -p
  jsonwebtoken` now locks rsa 0.10.0. The only API break that reached this code is
  `EncodingKey::from_secret` returning a `Result` (12.0 rejects empty HMAC keys), in one test in
  `sdk-rust/tests/assertion.rs`. `cargo fmt --all --check`, `cargo clippy --workspace
  --all-targets --locked -- -D warnings` and `cargo test --workspace --locked` pass on toolchain
  1.99.1.
