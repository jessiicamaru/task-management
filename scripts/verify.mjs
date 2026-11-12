#!/usr/bin/env node
/**
 * The CI gates, locally (#121). One command answers "will CI pass?" before pushing:
 *
 *   npm run verify                 lint, typecheck, format check and tests, in server/ and web/
 *   npm run verify -- --only web   one package
 *   npm run verify -- --no-test    the static gates only (seconds, no database needed)
 *   npm run fix                    eslint --fix and prettier --write, in both packages
 *
 * Two phases. The static gates (lint, typecheck, format, and the structure check from #119) run
 * in parallel: they are cheap and
 * single-threaded. Then the test suites, one package at a time: each is already parallel inside,
 * and running both at once overloads a laptop until timing-sensitive tests time out. Output is
 * printed only for a gate that fails, so the log is the failures, not eight interleaved streams.
 * The tests need the compose database (`docker compose up -d db`) and say so if it is not
 * running.
 *
 * `verify` never changes a file. `fix` is separate on purpose: a check that rewrites code nobody
 * asked it to touch hides what it changed.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES = ['server', 'web'];

const args = process.argv.slice(2);
const mode = args.includes('--fix') ? 'fix' : 'verify';
const onlyIndex = args.indexOf('--only');
const only = onlyIndex >= 0 ? args[onlyIndex + 1] : undefined;
const noTest = args.includes('--no-test');

if (only && !PACKAGES.includes(only)) {
  console.error(`--only must be one of: ${PACKAGES.join(', ')}`);
  process.exit(2);
}

// The same scripts CI runs (.github/workflows/ci.yml), in the same order of cost.
const STATIC = ['lint', 'typecheck', 'format:check'];
const TESTS = noTest ? [] : ['test:coverage'];
// lint:fix before format: ESLint's fixes are then formatted, not the other way round.
const FIX = ['lint:fix', 'format'];

const packages = PACKAGES.filter((p) => !only || p === only);
for (const pkg of packages) {
  if (!existsSync(new URL(`../${pkg}/node_modules`, import.meta.url))) {
    console.error(`${pkg}/node_modules is missing: run \`npm ci\` in ${pkg}/ first.`);
    process.exit(2);
  }
}

const gates = packages.flatMap((pkg) =>
  (mode === 'fix' ? FIX : [...STATIC, ...TESTS]).map((script) => ({ pkg, script })),
);
// Repository-wide static gates (root package.json), run with the per-package ones.
if (mode === 'verify') gates.unshift({ pkg: '.', script: 'structure' });
const ROOT_GATES = ['structure'];
const total = gates.length;
const started = Date.now();
const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)}s`;

function run({ pkg, script }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let output = '';
    // One command line built only from the fixed lists above, never from user input: a shell is
    // needed because npm is npm.cmd on Windows.
    const child = spawn(`npm run --silent ${script}`, {
      cwd: pkg === '.' ? ROOT : `${ROOT}${pkg}`,
      shell: true,
      env: { ...process.env, FORCE_COLOR: '1' },
    });
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (err) =>
      resolve({ pkg, script, code: 1, output: String(err), took: seconds(t0) }),
    );
    child.on('close', (code) =>
      resolve({ pkg, script, code: code ?? 1, output, took: seconds(t0) }),
    );
  });
}

// fix runs sequentially within a package (lint:fix, then format); everything else in parallel.
const results = [];
let done = 0;
const report = (result) => {
  done += 1;
  const status = result.code === 0 ? 'passed' : 'FAILED';
  console.log(
    `[${mode} ${done}/${total}] ${result.pkg} ${result.script} … ${status} in ${result.took}`,
  );
  results.push(result);
};

if (mode === 'fix') {
  await Promise.all(
    packages.map(async (pkg) => {
      for (const script of FIX) report(await run({ pkg, script }));
    }),
  );
} else {
  const staticGates = gates.filter(
    (g) => STATIC.includes(g.script) || ROOT_GATES.includes(g.script),
  );
  await Promise.all(staticGates.map((gate) => run(gate).then(report)));
  for (const gate of gates.filter((g) => TESTS.includes(g.script))) report(await run(gate));
}

const failed = results.filter((r) => r.code !== 0);
for (const r of failed) {
  console.log(
    `\n──── ${r.pkg} ${r.script} (exit ${r.code}) ${'─'.repeat(40)}\n${r.output.trimEnd()}`,
  );
}

console.log(
  failed.length === 0
    ? `\n${mode}: all ${total} gates passed in ${seconds(started)}`
    : `\n${mode}: ${failed.length} of ${total} failed in ${seconds(started)}: ${failed
        .map((r) => `${r.pkg} ${r.script}`)
        .join(', ')}`,
);
process.exit(failed.length === 0 ? 0 : 1);
