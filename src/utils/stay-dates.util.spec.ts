import { latestCurrentDate, normalizeStayRange } from './stay-dates.util';

describe('normalizeStayRange', () => {
  it('treats a same-day request as a one-night day-use stay', () => {
    expect(normalizeStayRange('2026-08-05', '2026-08-05')).toEqual({
      ok: true,
      checkInDate: '2026-08-05',
      checkOutDate: '2026-08-06',
      nights: 1,
    });
  });

  it('leaves a normal range untouched', () => {
    expect(normalizeStayRange('2026-08-05', '2026-08-07')).toEqual({
      ok: true,
      checkInDate: '2026-08-05',
      checkOutDate: '2026-08-07',
      nights: 2,
    });
  });

  it('rejects a check-out before check-in', () => {
    const stay = normalizeStayRange('2026-08-07', '2026-08-05');
    expect(stay.ok).toBe(false);
    expect(stay).toHaveProperty(
      'reason',
      'Check-out date cannot be before check-in date',
    );
  });

  it('rejects unparseable dates', () => {
    expect(normalizeStayRange('not-a-date', '2026-08-05').ok).toBe(false);
  });

  it('rolls a same-day stay over a month boundary', () => {
    expect(normalizeStayRange('2026-08-31', '2026-08-31')).toMatchObject({
      checkOutDate: '2026-09-01',
      nights: 1,
    });
  });

  it('counts nights across a DST change as whole days', () => {
    // US DST ends 2026-11-01; the range is 3 calendar days regardless.
    expect(normalizeStayRange('2026-10-31', '2026-11-03')).toMatchObject({
      nights: 3,
    });
  });
});

describe('latestCurrentDate', () => {
  it('is UTC today while UTC+14 is still on the same date', () => {
    expect(latestCurrentDate(new Date('2026-08-05T09:00:00Z'))).toBe(
      '2026-08-05',
    );
  });

  it('rolls to tomorrow once it is tomorrow in UTC+14', () => {
    expect(latestCurrentDate(new Date('2026-08-05T10:00:00Z'))).toBe(
      '2026-08-06',
    );
  });
});
