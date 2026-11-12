#!/usr/bin/env node
/**
 * Bundle size of the web build (#64): the gzip size of everything in web/dist/assets, as a browser
 * downloads it. Fails above the budget, and writes a table to the GitHub job summary when there is
 * one. A dependency that doubles the bundle is otherwise invisible until someone loads the app on
 * mobile data.
 *
 *   node scripts/ci/bundle-size.mjs [dist-dir]        # default: web/dist
 *
 * BUNDLE_BUDGET_KB overrides the budget. Raising it is allowed — in the PR that needs it, with the
 * reason in the description.
 */
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

// About 224 KB when this was written (November 2026), plus room for normal growth.
const BUDGET_KB = Number(process.env.BUNDLE_BUDGET_KB ?? 280);
const dist = process.argv[2] ?? 'web/dist';
const assets = join(dist, 'assets');

const files = readdirSync(assets)
  .filter((name) => /\.(js|css)$/.test(name))
  .map((name) => {
    const bytes = readFileSync(join(assets, name));
    return {
      name,
      raw: statSync(join(assets, name)).size,
      gzip: gzipSync(bytes, { level: 9 }).length,
    };
  })
  .sort((a, b) => b.gzip - a.gzip);

const kb = (n) => (n / 1024).toFixed(1);
const total = files.reduce((sum, f) => ({ raw: sum.raw + f.raw, gzip: sum.gzip + f.gzip }), {
  raw: 0,
  gzip: 0,
});
const over = total.gzip / 1024 > BUDGET_KB;

const rows = files.map((f) => `| \`${f.name}\` | ${kb(f.raw)} KB | ${kb(f.gzip)} KB |`);
const table = [
  '### Web bundle size',
  '',
  '| File | Raw | Gzip |',
  '| --- | ---: | ---: |',
  ...rows,
  `| **Total** | **${kb(total.raw)} KB** | **${kb(total.gzip)} KB** |`,
  '',
  `Budget: ${BUDGET_KB} KB gzip — ${over ? '**over budget**' : 'within budget'}.`,
].join('\n');

console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);

if (over) {
  console.error(
    `\nThe web bundle is ${kb(total.gzip)} KB gzip, over the ${BUDGET_KB} KB budget. Find what grew ` +
      '(the table above, largest first), or raise BUDGET_KB in this script with a reason in the PR.',
  );
  process.exit(1);
}
