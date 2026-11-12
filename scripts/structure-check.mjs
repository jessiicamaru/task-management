#!/usr/bin/env node
/**
 * Code structure limits (#119). Measures every tracked TypeScript file in server/ and web/:
 *
 *   lines per file            hard limit 500 (target 300)
 *   code files per folder     hard limit 25
 *   complexity per function   hard limit 20 (ESLint's cyclomatic `complexity`)
 *
 * What already exceeds a limit is recorded in scripts/structure-baseline.json and may not grow.
 * A new excess fails, a recorded one that grows fails, and one that shrinks or disappears fails
 * too until the baseline is rewritten — so the baseline can only move down.
 *
 *   npm run structure                       check
 *   npm run structure -- --write-baseline   record the current state (after an improvement)
 *
 * Not a style gate: the point is to make "this file is too big" a visible decision.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASELINE = join(ROOT, 'scripts/structure-baseline.json');
const LIMITS = { fileLines: 500, folderFiles: 25, complexity: 20 };
const PACKAGES = ['server', 'web'];

// Excluded on purpose: type declarations are not code anyone reads for logic.
const isMeasured = (path) => /\.(ts|tsx)$/.test(path) && !path.endsWith('.d.ts');

const files = execFileSync('git', ['ls-files', '--', ...PACKAGES], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter(isMeasured);

const violations = { fileLines: {}, folderFiles: {}, complexity: {} };

// Lines per file.
for (const file of files) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const lines = text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0);
  if (lines > LIMITS.fileLines) violations.fileLines[file] = lines;
}

// Code files directly in each folder.
const perFolder = new Map();
for (const file of files) perFolder.set(dirname(file), (perFolder.get(dirname(file)) ?? 0) + 1);
for (const [folder, count] of perFolder) {
  if (count > LIMITS.folderFiles) violations.folderFiles[folder] = count;
}

// Complexity per function: ESLint's own rule, through each package's ESLint and TypeScript parser,
// with only that rule enabled and no type information, so it takes seconds rather than a full lint.
for (const pkg of PACKAGES) {
  const pkgDir = join(ROOT, pkg);
  const require = createRequire(join(pkgDir, 'package.json'));
  const { ESLint } = await import(pathToFileURL(require.resolve('eslint')).href);
  const parser = await import(pathToFileURL(require.resolve('@typescript-eslint/parser')).href);
  const eslint = new ESLint({
    cwd: pkgDir,
    overrideConfigFile: true,
    overrideConfig: [
      { ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/*.d.ts'] },
      {
        files: ['**/*.ts', '**/*.tsx'],
        languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
        linterOptions: { reportUnusedDisableDirectives: 'off', noInlineConfig: true },
        rules: { complexity: ['error', LIMITS.complexity] },
      },
    ],
  });
  const tracked = files.filter((f) => f.startsWith(`${pkg}/`)).map((f) => join(ROOT, f));
  for (const result of await eslint.lintFiles(tracked)) {
    const file = result.filePath.slice(ROOT.length).replaceAll('\\', '/');
    for (const message of result.messages) {
      if (message.ruleId !== 'complexity') continue;
      // "Function 'can' has a complexity of 51." / "Arrow function has a complexity of 20."
      const name =
        /^(?:Async )?(?:Method|Function|Async method|Async function) '([^']+)'/.exec(
          message.message,
        )?.[1] ??
        /'([^']+)'/.exec(message.message)?.[1] ??
        '<anonymous>';
      const value = Number(/complexity of (\d+)/.exec(message.message)?.[1]);
      const key = `${file} ${name}`;
      // Anonymous functions in one file share a key; the worst one is what is tracked.
      violations.complexity[key] = Math.max(violations.complexity[key] ?? 0, value);
    }
  }
}

const sortKeys = (object) =>
  Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));
const current = {
  fileLines: sortKeys(violations.fileLines),
  folderFiles: sortKeys(violations.folderFiles),
  complexity: sortKeys(violations.complexity),
};

if (process.argv.includes('--write-baseline')) {
  writeFileSync(BASELINE, `${JSON.stringify({ limits: LIMITS, violations: current }, null, 2)}\n`);
  const count = Object.values(current).reduce((n, v) => n + Object.keys(v).length, 0);
  console.log(
    `structure: baseline written with ${count} recorded excesses (${BASELINE.slice(ROOT.length)})`,
  );
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')).violations;
const worse = [];
const better = [];
for (const metric of Object.keys(current)) {
  const limit = LIMITS[metric];
  for (const [key, value] of Object.entries(current[metric])) {
    const recorded = baseline[metric]?.[key];
    if (recorded === undefined)
      worse.push(`${metric}: ${key} is ${value}, over the limit of ${limit}`);
    else if (value > recorded)
      worse.push(`${metric}: ${key} grew ${recorded} -> ${value} (limit ${limit})`);
    else if (value < recorded) better.push(`${metric}: ${key} ${recorded} -> ${value}`);
  }
  for (const [key, recorded] of Object.entries(baseline[metric] ?? {})) {
    if (current[metric][key] === undefined)
      better.push(`${metric}: ${key} ${recorded} -> within the limit`);
  }
}

const measured = `${files.length} files, ${perFolder.size} folders`;
if (worse.length > 0) {
  console.error(`structure: over the limits (${measured}):\n  ${worse.join('\n  ')}`);
  console.error(
    '\nSplit the file or function. A recorded excess may not grow; a new one may not appear.',
  );
}
if (better.length > 0) {
  console.error(
    `structure: improved — record it so it cannot grow back:\n  ${better.join('\n  ')}`,
  );
  console.error(
    '\nRun `npm run structure -- --write-baseline` and commit scripts/structure-baseline.json.',
  );
}
if (worse.length > 0 || better.length > 0) process.exit(1);

const recorded = Object.values(baseline).reduce((n, v) => n + Object.keys(v).length, 0);
console.log(`structure: ok (${measured}; ${recorded} recorded excesses, none grew)`);
