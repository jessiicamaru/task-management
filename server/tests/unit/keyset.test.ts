import { describe, expect, it } from 'vitest';

import { decodeCursor, encodeCursor, keysetCondition } from '../../src/db/keyset.js';

describe('keyset cursors', () => {
  it('round-trips a cursor, including a NULL value', () => {
    for (const cursor of [
      { v: '2026-11-11 10:00:00.123456+00', id: 'a' },
      { v: null, id: 'b' },
    ]) {
      expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    }
  });

  it.each([undefined, '', 'not base64 json', Buffer.from('{"id":1}').toString('base64url')])(
    'ignores %j',
    (raw) => {
      expect(decodeCursor(raw)).toBeUndefined();
    },
  );

  it('compares the row value and id, in the sort direction', () => {
    const params: unknown[] = ['project'];
    const sql = keysetCondition(
      { column: 't.created_at', id: 't.id', direction: 'DESC' },
      { v: 'x', id: 'y' },
      params,
    );

    expect(sql).toBe('(t.created_at, t.id) < ($3, $2)');
    expect(params).toEqual(['project', 'y', 'x']);
  });

  it('keeps the NULL tail reachable under NULLS LAST', () => {
    const fromValue = keysetCondition(
      { column: 't.due_date', id: 't.id', direction: 'ASC', nullsLast: true },
      { v: 'x', id: 'y' },
      [],
    );
    const fromNull = keysetCondition(
      { column: 't.due_date', id: 't.id', direction: 'ASC', nullsLast: true },
      { v: null, id: 'y' },
      [],
    );

    expect(fromValue).toBe('((t.due_date, t.id) > ($2, $1) OR t.due_date IS NULL)');
    expect(fromNull).toBe('(t.due_date IS NULL AND t.id > $1)');
  });
});
