/**
 * Keyset ("cursor") pagination shared by every list endpoint.
 *
 * Two things this gets right that a naive `(col, id) < ($1, $2)` does not:
 *
 * - **Precision.** PostgreSQL keeps timestamps to the microsecond; a JavaScript `Date` keeps
 *   milliseconds. A cursor built from the row's `Date` points *between* rows that share a
 *   millisecond, so the next page skips some of them (descending) or repeats them, possibly forever
 *   (ascending). The cursor value therefore comes from SQL as text (`col::text`), which round-trips
 *   exactly. Select it with `cursorColumn(col)` and read it back from `CURSOR_KEY`.
 * - **NULLs.** Under `NULLS LAST`, a row comparison against a NULL is NULL, so every row without a
 *   value vanishes after the first page and a cursor sitting on a NULL row matches the wrong rows.
 *   `keysetCondition` handles both sides of the boundary explicitly.
 *
 * The cursor is opaque to clients: base64url JSON `{ v, id }`.
 */

export const CURSOR_KEY = 'cursorValue';

export interface Cursor {
  /** The sort column's value on the last row of the page, as PostgreSQL printed it. */
  v: string | null;
  id: string;
}

/** The select-list entry that carries the cursor value: `<column>::text AS "cursorValue"`. */
export function cursorColumn(column: string): string {
  return `${column}::text AS "${CURSOR_KEY}"`;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

/** `undefined` for anything that is not a cursor this module issued. */
export function decodeCursor(raw: string | undefined): Cursor | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    if (
      parsed &&
      typeof parsed.id === 'string' &&
      (typeof parsed.v === 'string' || parsed.v === null)
    ) {
      return { v: parsed.v, id: parsed.id };
    }
  } catch {
    // Not base64url JSON.
  }
  return undefined;
}

/**
 * The WHERE condition selecting the rows after `cursor` in `ORDER BY column dir [NULLS LAST], id dir`.
 * Pushes its parameters onto `params`. Pass `nullsLast` for a nullable column sorted `NULLS LAST`.
 */
export function keysetCondition(
  {
    column,
    id,
    direction,
    nullsLast = false,
  }: {
    column: string;
    id: string;
    direction: 'ASC' | 'DESC';
    nullsLast?: boolean;
  },
  cursor: Cursor,
  params: unknown[],
): string {
  const op = direction === 'DESC' ? '<' : '>';
  const idParam = `$${params.push(cursor.id)}`;

  if (cursor.v === null) {
    // Only the NULL tail is left, ordered by id.
    return `(${column} IS NULL AND ${id} ${op} ${idParam})`;
  }

  const valueParam = `$${params.push(cursor.v)}`;
  const after = `(${column}, ${id}) ${op} (${valueParam}, ${idParam})`;
  return nullsLast ? `(${after} OR ${column} IS NULL)` : after;
}
