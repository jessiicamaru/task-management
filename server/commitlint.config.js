// Scopes: the ones the gh-issue-create / gh-pr-create skills name, plus those the backlog titles
// and the /dev-new-session workflow already use. See docs/commits.md.
const scopes = [
  'api',
  'auth',
  'users',
  'projects',
  'tasks',
  'db',
  'config',
  'health',
  'web',
  'ui',
  'docker',
  'ci',
  'deploy',
  'docs',
  'test',
  'tooling',
  'repo',
  'obs',
  'e2e',
  'quality',
  'setup',
  'specs',
];

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [2, 'always', scopes],
    // config-conventional also forbids sentence-case and pascal-case, which rejects subjects that
    // start with a proper noun ("OpenAPI 3.1 …", "ESLint 9 …", "Express …"). Subjects are still
    // written lower case by convention (docs/commits.md); only Title Case and SHOUTING are refused.
    'subject-case': [2, 'never', ['start-case', 'upper-case']],
  },
};
