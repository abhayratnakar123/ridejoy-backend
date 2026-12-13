/**
 * Keyset pagination cursors: `<timestamp>|<uuid>`, base64'd.
 *
 * Every admin list pages with `(created_at, id) < (:ts, :id)`. That predicate
 * is only correct if `:ts` is the *same wall-clock value Postgres stores*, and
 * building it with `date.toISOString()` is not.
 *
 * Two ways it went wrong:
 *
 * 1. **Timezone.** These columns are `timestamp without time zone` holding
 *    UTC. node-postgres parses that into a JS Date as if it were local time,
 *    so on a server running IST a row stored at 11:13 comes back as 11:13
 *    local and `toISOString()` renders it 05:43Z. The cursor then points 5½
 *    hours earlier than the row it was made from and the next page skips every
 *    row in between — on one 109-row table, page two came back empty and nine
 *    bookings were unreachable. It only shows up when the app server's zone is
 *    not UTC, which is why it survived: production containers run UTC and
 *    developers' machines do not.
 *
 * 2. **Precision.** Postgres keeps microseconds; a JS Date keeps
 *    milliseconds. A row at `.221522` renders as `.221`, and any row sharing
 *    that millisecond sorts above the cursor and is skipped. Bulk-imported or
 *    seeded rows share timestamps often.
 *
 * `cursorTimestamp` takes either — the text Postgres rendered (preferred: full
 * microseconds, no zone involved) or the Date the driver handed back (read
 * back in local components, so it round-trips to the stored value).
 */

/** Two digits, for the local-component formatter below. */
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * The value to put in a cursor.
 *
 * Pass the string from `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.US')` where the
 * query can select one — it keeps microseconds and never touches a timezone.
 * Passing the driver's Date is correct too, to the millisecond.
 */
export function cursorTimestamp(value: Date | string): string {
  if (typeof value === 'string') return value;
  // Local components on purpose: the driver built this Date by reading a
  // zone-less UTC timestamp as local time, so the local components are the
  // stored value and `toISOString()` is not.
  return (
    `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}` +
    `T${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}` +
    `.${pad(value.getMilliseconds(), 3)}`
  );
}

/** `<timestamp>|<id>`, base64'd, as every admin list's `next_cursor`. */
export function encodeCursor(timestamp: Date | string, id: string): string {
  return Buffer.from(`${cursorTimestamp(timestamp)}|${id}`).toString('base64');
}

/**
 * The two halves of a cursor, or null when it is missing or malformed — a
 * hand-edited cursor should drop the client to page one, not throw a 500 or
 * feed junk into a timestamp cast.
 */
export function decodeCursor(
  cursor: string | undefined | null,
): { ts: string; id: string } | null {
  if (!cursor) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(cursor, 'base64').toString('utf8');
  } catch {
    return null;
  }
  const separator = decoded.lastIndexOf('|');
  if (separator <= 0) return null;
  const ts = decoded.slice(0, separator);
  const id = decoded.slice(separator + 1);
  // A timestamp Postgres can cast, and a uuid — anything else is not ours.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z?$/.test(ts))
    return null;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return null;
  return { ts, id };
}

/** The select fragment that renders a timestamp column for a cursor, keeping
 *  the microseconds a JS Date would drop. */
export function cursorSelect(column: string, alias: string): string {
  return `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS ${alias}`;
}
