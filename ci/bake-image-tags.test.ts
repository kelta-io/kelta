// node --test ci/bake-image-tags.test.ts   (Node >= 24)
//
// Static guard on ci.yml's four JVM bakes (e2e, templates, mcp-replay, upgrade's HEAD bake).
// Each must tag its --load images with compose's <project>-<service> names: untagged, `docker
// compose up` rebuilt every service unlabelled and a concurrent job's ci/docker-reclaim.sh
// deleted it before the container create ("No such image: ci-<run>-e2e1-kelta-worker:latest",
// run 46427239739; PLT-1030/PLT-1056). And the one retry stays gated on Maven's negative-cache
// line, so a compile error, or a dependency the mirror does not serve, fails the step.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const REPO = join(import.meta.dirname, '..');
const WORKFLOW = readFileSync(join(REPO, '.github/workflows/ci.yml'), 'utf8');
const NEGATIVE_CACHE = "grep -q 'This failure was cached in the local repository' \"$RUNNER_TEMP/bake.log\" || exit 1";

// The `<job>:` block, from its key up to the next two-space-indented job key (or EOF).
function jobBlock(job: string): string {
  const lines = WORKFLOW.split('\n');
  const start = lines.indexOf(`  ${job}:`);
  assert.notEqual(start, -1, `ci.yml has no ${job} job`);
  const end = lines.findIndex((line, i) => i > start && /^ {2}[a-z][\w-]*:\s*$/.test(line));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

// The named step's lines, up to the next step.
function stepBlock(job: string, name: string): string {
  const lines = jobBlock(job).split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.notEqual(start, -1, `${job} has no "${name}" step`);
  const end = lines.findIndex((line, i) => i > start && /^ {6}- name: /.test(line));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

const BAKES: Array<{ job: string; step: string; services: string[]; retries: boolean }> = [
  { job: 'e2e', step: 'Build service images (JVM, persistent builder cache)',
    services: ['kelta-auth', 'kelta-worker', 'kelta-gateway', 'kelta-ui', 'kelta-mcp'], retries: true },
  { job: 'templates', step: 'Build service images (JVM, persistent builder cache)',
    services: ['kelta-auth', 'kelta-worker', 'kelta-gateway', 'kelta-ui'], retries: true },
  { job: 'mcp-replay', step: 'Build service images (JVM, persistent builder cache)',
    services: ['kelta-auth', 'kelta-worker', 'kelta-gateway', 'kelta-ui', 'kelta-mcp'], retries: true },
  { job: 'upgrade', step: 'Build HEAD service images (JVM, persistent builder cache)',
    services: ['kelta-auth', 'kelta-worker', 'kelta-gateway', 'kelta-ui'], retries: false },
];

describe('ci.yml JVM bakes', () => {
  for (const { job, step, services, retries } of BAKES) {
    describe(job, () => {
      const run = stepBlock(job, step);

      it('bakes exactly its services plus cerbos', () => {
        assert.match(run, new RegExp(`SERVICES=\\(${services.join(' ')}\\)`));
        assert.match(run, /"\$\{SERVICES\[@\]\}" cerbos/);
      });

      it("tags each service with compose's <project>-<service> name", () => {
        assert.ok(
          run.includes('for s in "${SERVICES[@]}"; do TAGS+=(--set "${s}.tags=${COMPOSE_PROJECT_NAME}-${s}"); done'),
          `${job}: the bake no longer builds the per-service tags`,
        );
        assert.match(run, /--load --set "\*\.labels\.io\.kelta\.ci\.loaded-at=\$\(date \+%s\)" "\$\{TAGS\[@\]\}"/);
      });

      it(retries ? 'retries only on the Maven negative-cache line' : 'does not retry', () => {
        const bakeCalls = run.split('\n').filter((line) => /^\s+bake\s*(2>&1.*)?$/.test(line)).length;
        if (retries) {
          assert.ok(run.includes(NEGATIVE_CACHE), `${job}: the retry is no longer gated on the negative-cache line`);
          assert.equal(bakeCalls, 2, `${job}: expected one build and one retry`);
        } else {
          assert.equal(bakeCalls, 0);
          assert.ok(!run.includes('|| exit 1'), `${job}: unexpected retry`);
        }
      });
    });
  }
});
