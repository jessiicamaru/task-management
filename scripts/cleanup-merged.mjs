#!/usr/bin/env node
/**
 * Removes local branches, and the worktrees they are checked out in, whose pull requests have been
 * merged (#123).
 *
 *   npm run cleanup                              dry run: what would be removed, and why
 *   npm run cleanup -- --apply                   remove it
 *   npm run cleanup -- --include-agent-worktrees also consider worktrees under .claude/worktrees/
 *   npm run cleanup -- --prefix 02                only branches whose name starts with 02
 *
 * "Merged" comes from GitHub, not from git: this repository merges with rebase, which gives every
 * commit a new SHA on main, so `git branch --merged` does not recognise most merged branches. A
 * branch counts as merged when its pull request is MERGED and the branch has no commit beyond
 * what that PR contained; a branch without a PR counts when `git cherry` finds every one of its
 * commits already on origin/main.
 *
 * Never removed: main, the current branch and worktree, a worktree with uncommitted or untracked
 * changes, a branch with commits pushed after its PR merged, and (unless asked) worktrees that an
 * editor or agent manages under .claude/worktrees/. Every removed branch is printed with its SHA;
 * `git branch <name> <sha>` restores it.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const apply = process.argv.includes('--apply');
const includeAgent = process.argv.includes('--include-agent-worktrees');
// A plain prefix, not a pattern: enough to narrow a run, and nothing to compile from an argument.
const prefixIndex = process.argv.indexOf('--prefix');
const prefix = prefixIndex >= 0 ? (process.argv[prefixIndex + 1] ?? '') : null;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};
const norm = (path) => resolve(path).replaceAll('\\', '/').toLowerCase();
/** Every commit of the branch has a patch-equivalent on origin/main (`git cherry` marks them -). */
const allOnMain = (branch) => {
  const cherry = tryGit('cherry', 'origin/main', branch) ?? '+';
  return cherry === '' || cherry.split('\n').every((line) => line.startsWith('-'));
};

git('fetch', '--quiet', '--prune', 'origin');
const here = norm(git('rev-parse', '--show-toplevel'));
const current = tryGit('branch', '--show-current') ?? '';

// Worktrees, keyed by the branch checked out in them.
const worktrees = new Map();
for (const block of git('worktree', 'list', '--porcelain').split(/\n\n+/)) {
  const path = /^worktree (.+)$/m.exec(block)?.[1];
  const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
  if (path && branch) worktrees.set(branch, path);
}

// Pull requests by head branch: one call for all of them.
const prs = new Map();
const listed = execFileSync(
  'gh',
  [
    'pr',
    'list',
    '--state',
    'all',
    '--limit',
    '500',
    '--json',
    'number,state,headRefName,headRefOid',
  ],
  { encoding: 'utf8' },
);
for (const pr of JSON.parse(listed)) {
  const known = prs.get(pr.headRefName);
  // An open PR wins over an older merged one for the same branch name.
  if (!known || pr.state === 'OPEN' || (known.state !== 'OPEN' && pr.number > known.number)) {
    prs.set(pr.headRefName, pr);
  }
}

const branches = git('for-each-ref', 'refs/heads', '--format=%(refname:short) %(objectname)')
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [name, sha] = line.split(' ');
    return { name, sha };
  });

const remove = [];
const keep = [];
for (const { name, sha } of branches) {
  const worktree = worktrees.get(name);
  const why = (reason) => keep.push({ name, reason });

  if (name === 'main' || (prefix !== null && !name.startsWith(prefix))) continue;
  if (name === current) {
    why('the current branch');
    continue;
  }
  if (worktree && norm(worktree) === here) {
    why('checked out in this worktree');
    continue;
  }
  if (worktree && !includeAgent && norm(worktree).includes('/.claude/worktrees/')) {
    why(`in an agent-managed worktree (${worktree}); pass --include-agent-worktrees`);
    continue;
  }

  const pr = prs.get(name);
  let merged = '';
  if (pr?.state === 'OPEN') {
    why(`PR #${pr.number} is open`);
    continue;
  } else if (pr?.state === 'MERGED') {
    // Anything on the branch that the merged PR did not contain was pushed after the merge.
    const extra =
      sha === pr.headRefOid
        ? 0
        : tryGit('cat-file', '-e', `${pr.headRefOid}^{commit}`) !== null
          ? Number(git('rev-list', '--count', `${pr.headRefOid}..${sha}`))
          : NaN;
    if (Number.isNaN(extra)) {
      why(`PR #${pr.number} merged, but its head commit is not here to compare with; fetch it`);
      continue;
    }
    // The PR may have been rebased on GitHub before merging (update branch): then the local
    // commits differ by SHA only. `git cherry` compares patches, so it still recognises them.
    if (extra > 0 && !allOnMain(name)) {
      why(`PR #${pr.number} merged, but the branch has ${extra} commit(s) not in it`);
      continue;
    }
    merged = extra > 0 ? `PR #${pr.number} merged (rebased on GitHub)` : `PR #${pr.number} merged`;
  } else {
    // No PR: merged if every commit has an equivalent on origin/main.
    if (allOnMain(name)) {
      merged = 'all commits already on origin/main';
    } else {
      why(pr?.state === 'CLOSED' ? `PR #${pr.number} was closed without merging` : 'not merged');
      continue;
    }
  }

  if (worktree && (tryGit('-C', worktree, 'status', '--porcelain') ?? 'unreadable') !== '') {
    why(`${merged}, but its worktree ${worktree} has uncommitted or untracked changes`);
    continue;
  }
  remove.push({ name, sha, worktree, merged });
}

console.log(
  `${apply ? 'Removing' : 'Would remove (dry run; --apply to remove)'}: ${remove.length}`,
);
for (const { name, sha, worktree, merged } of remove) {
  console.log(
    `  ${name}  ${sha.slice(0, 12)}  ${merged}${worktree ? `  [worktree ${worktree}]` : ''}`,
  );
}
console.log(`\nKeeping: ${keep.length}`);
for (const { name, reason } of keep) console.log(`  ${name}  ${reason}`);

if (!apply) process.exit(0);

for (const { name, sha, worktree } of remove) {
  if (worktree) git('worktree', 'remove', worktree);
  git('branch', '-D', name);
  console.log(`removed ${name} (restore: git branch ${name} ${sha})`);
}
git('worktree', 'prune');
