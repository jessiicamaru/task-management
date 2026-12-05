// DELIBERATELY BROKEN: the #45 drill. Do not copy.
//
// The classic migration that passes CI and fails in production: the backfill is wrong for real
// data. CI migrates empty databases, where the UPDATE touches no row and succeeds. Production has
// users, and a name longer than one character does not fit char(1), so the UPDATE fails with
// "value too long for type character(1)". The migration's transaction rolls back (the column is
// not left behind), the entrypoint exits non-zero, Render marks the deploy failed and keeps the
// previous instance serving. It is withdrawn right after the drill (scripts/ci/withdrawn-migrations.txt).
exports.up = (pgm) => {
  pgm.addColumn('users', { initial: { type: 'char(1)' } });
  pgm.sql('UPDATE users SET initial = name');
};

exports.down = (pgm) => {
  pgm.dropColumn('users', 'initial');
};
