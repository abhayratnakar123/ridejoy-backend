import {
  cursorSelect,
  cursorTimestamp,
  decodeCursor,
  encodeCursor,
} from './keyset-cursor';

describe('cursorTimestamp', () => {
  it('keeps the microseconds Postgres rendered', () => {
    expect(cursorTimestamp('2026-06-05T11:13:14.221522')).toBe(
      '2026-06-05T11:13:14.221522',
    );
  });

  it('reads a driver Date in local components, not UTC', () => {
    // The driver builds this Date by reading a zone-less UTC timestamp as
    // local time, so 11:13 local IS the stored value. `toISOString()` would
    // render it in UTC and move the cursor by the server's offset — on IST,
    // 5½ hours earlier than the row it came from.
    const fromDriver = new Date(2026, 5, 5, 11, 13, 14, 221);
    expect(cursorTimestamp(fromDriver)).toBe('2026-06-05T11:13:14.221');
    expect(cursorTimestamp(fromDriver)).not.toBe(fromDriver.toISOString());
  });

  it('pads every component', () => {
    expect(cursorTimestamp(new Date(2026, 0, 2, 3, 4, 5, 6))).toBe(
      '2026-01-02T03:04:05.006',
    );
  });
});

describe('encodeCursor / decodeCursor', () => {
  const id = '9984458f-aae5-45d2-aee0-3019a9c9f54b';

  it('round-trips a microsecond timestamp', () => {
    const cursor = encodeCursor('2026-06-05T11:13:14.221522', id);
    expect(decodeCursor(cursor)).toEqual({
      ts: '2026-06-05T11:13:14.221522',
      id,
    });
  });

  it('round-trips a driver Date', () => {
    const cursor = encodeCursor(new Date(2026, 5, 5, 11, 13, 14, 221), id);
    expect(decodeCursor(cursor)).toEqual({ ts: '2026-06-05T11:13:14.221', id });
  });

  it('reads nothing as page one rather than throwing', () => {
    expect(decodeCursor(undefined)).toBeNull();
    expect(decodeCursor('')).toBeNull();
  });

  it('refuses a cursor that is not ours', () => {
    // A hand-edited cursor must not reach a timestamp cast.
    expect(
      decodeCursor(Buffer.from('not-a-date|' + id).toString('base64')),
    ).toBeNull();
    expect(
      decodeCursor(
        Buffer.from('2026-06-05T11:13:14.221|nope').toString('base64'),
      ),
    ).toBeNull();
    expect(
      decodeCursor(Buffer.from('no-separator').toString('base64')),
    ).toBeNull();
    expect(decodeCursor("'; DROP TABLE bookings;--")).toBeNull();
  });

  it('accepts the trailing Z older cursors carry', () => {
    // Cursors already in flight when this shipped.
    const cursor = Buffer.from(`2026-06-05T05:43:14.221Z|${id}`).toString(
      'base64',
    );
    expect(decodeCursor(cursor)?.ts).toBe('2026-06-05T05:43:14.221Z');
  });
});

describe('cursorSelect', () => {
  it('renders the column with microseconds under an alias', () => {
    expect(cursorSelect('b.created_at', 'created_at_cursor')).toBe(
      `to_char(b.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS created_at_cursor`,
    );
  });
});
