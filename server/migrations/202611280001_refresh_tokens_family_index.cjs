exports.up = (pgm) => {
  // Reuse detection revokes a whole token family (`WHERE family_id = $1`), and nothing indexed
  // family_id, so it scanned refresh_tokens, a table that gains a row on every refresh (#139).
  // Transactional, not CONCURRENTLY: no production database exists yet. Once one does, an index on
  // a populated table must be built CONCURRENTLY (docs/database.md).
  pgm.createIndex('refresh_tokens', 'family_id');
};

exports.down = (pgm) => {
  pgm.dropIndex('refresh_tokens', 'family_id');
};
