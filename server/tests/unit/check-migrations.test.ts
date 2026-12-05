import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/*
 * scripts/ci/check-migrations.sh (#122) against a throwaway repository: a base branch with two
 * shipped migrations, then a change on top. Until #45 the script printed FAIL and exited 0 (its
 * loop ran in a pipe's subshell), so these assert the exit status, not only the output.
 */
const SCRIPT = readFileSync(new URL('../../../scripts/ci/check-migrations.sh', import.meta.url));
const DIR = 'server/migrations';

let repo: string;

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'pipe' });

function write(path: string, body = 'exports.up = () => {};\n') {
  writeFileSync(join(repo, path), body);
}

function commit(message: string) {
  git('add', '-A');
  git('commit', '-qm', message);
}

/** Runs the script from a copy inside the repo, so it finds that repo's withdrawn list. */
function check(withdrawn?: string) {
  mkdirSync(join(repo, 'scripts/ci'), { recursive: true });
  writeFileSync(join(repo, 'scripts/ci/check-migrations.sh'), SCRIPT);
  if (withdrawn !== undefined)
    writeFileSync(join(repo, 'scripts/ci/withdrawn-migrations.txt'), withdrawn);
  const run = spawnSync('sh', ['scripts/ci/check-migrations.sh', 'base'], {
    cwd: repo,
    encoding: 'utf8',
  });
  return { status: run.status, output: run.stdout + run.stderr };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'check-migrations-'));
  git('init', '-q', '-b', 'base');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  mkdirSync(join(repo, DIR), { recursive: true });
  write(`${DIR}/202610270001_initial.cjs`);
  write(`${DIR}/202611280001_index.cjs`);
  commit('base');
  git('switch', '-qc', 'change');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('check-migrations.sh', () => {
  it('passes with no change to the migrations', () => {
    expect(check().status).toBe(0);
  });

  it('passes a new migration that sorts after every shipped one', () => {
    write(`${DIR}/202612050001_new.cjs`);
    commit('new');
    expect(check()).toMatchObject({ status: 0, output: expect.stringContaining('ok    new') });
  });

  it.each([
    ['an older timestamp', () => write(`${DIR}/202611010001_old.cjs`), 'is not later than'],
    [
      'an edited shipped migration',
      () => write(`${DIR}/202611280001_index.cjs`, '// edited\n'),
      'was modified',
    ],
    [
      'a deleted shipped migration',
      () => rmSync(join(repo, DIR, '202611280001_index.cjs')),
      'was deleted',
    ],
  ])('fails, with a non-zero exit, on %s', (_what, change, message) => {
    change();
    commit('change');
    const result = check();
    expect(result.output).toContain(message);
    expect(result.status).toBe(1);
  });

  it('allows deleting a migration listed as withdrawn, and only that one', () => {
    rmSync(join(repo, DIR, '202611280001_index.cjs'));
    commit('withdraw');

    const listed = check(
      '# comment\n202611280001_index.cjs  failed in production, never applied (#45)\n',
    );
    expect(listed).toMatchObject({ status: 0, output: expect.stringContaining('ok    withdrawn') });

    // A name that only starts like the deleted one does not count.
    expect(check('202611280001_index.cjs.bak  something else\n').status).toBe(1);
  });
});
