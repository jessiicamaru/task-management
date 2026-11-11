#!/usr/bin/env node
/**
 * `npm audit` with an allowlist (#44). Fails on any high or critical advisory in the current
 * directory's lockfile unless it is listed in .github/audit-allowlist.json with a reason, a date
 * and an expiry. An expired entry fails too: an accepted risk is reviewed, not forgotten.
 *
 *   node ../scripts/ci/npm-audit.mjs        # from server/ or web/
 *
 * npm audit itself has no allowlist, and `--audit-level=high` alone would make the job fail on a
 * transitive advisory with no fix — and a gate that blocks every PR gets switched off.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const FAILING = new Set(['high', 'critical']);
const allowlistUrl = new URL('../../.github/audit-allowlist.json', import.meta.url);
const allowlist = JSON.parse(readFileSync(allowlistUrl, 'utf8')).advisories ?? [];
const today = new Date().toISOString().slice(0, 10);

// NPM_AUDIT_REPORT: read a saved `npm audit --json` instead (used to test this script).
let raw;
if (process.env.NPM_AUDIT_REPORT) {
  raw = readFileSync(process.env.NPM_AUDIT_REPORT, 'utf8');
} else {
  try {
    raw = execSync('npm audit --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  } catch (err) {
    // npm audit exits non-zero whenever it finds anything; the JSON is still on stdout.
    raw = err.stdout;
  }
}
const report = JSON.parse(raw);
if (report.error) {
  console.error(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
  process.exit(2);
}

// Each advisory once, keyed by its GHSA id (the `url` ends in it), with the packages it reaches.
const advisories = new Map();
for (const [pkg, vuln] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of vuln.via) {
    if (typeof via !== 'object' || !FAILING.has(via.severity)) continue;
    const id = via.url?.split('/').pop() ?? String(via.source);
    const entry = advisories.get(id) ?? { id, severity: via.severity, title: via.title, packages: new Set() };
    entry.packages.add(pkg);
    advisories.set(id, entry);
  }
}

let failed = false;
for (const advisory of advisories.values()) {
  const accepted = allowlist.find((a) => a.id === advisory.id);
  const where = [...advisory.packages].join(', ');
  if (!accepted) {
    failed = true;
    console.error(`FAIL  ${advisory.severity} ${advisory.id} ${advisory.title} (${where})`);
  } else if (accepted.expires < today) {
    failed = true;
    console.error(`FAIL  ${advisory.id}: allowlist entry expired on ${accepted.expires} — review it`);
  } else {
    console.log(`allow ${advisory.severity} ${advisory.id} (${where}): ${accepted.reason}`);
  }
}

const counts = report.metadata?.vulnerabilities ?? {};
console.log(
  `npm audit: ${counts.critical ?? 0} critical, ${counts.high ?? 0} high, ${counts.moderate ?? 0} moderate, ${counts.low ?? 0} low`,
);
if (failed) {
  console.error(
    'High or critical advisories above. Upgrade, or accept one in .github/audit-allowlist.json with a reason and an expiry.',
  );
  process.exit(1);
}
