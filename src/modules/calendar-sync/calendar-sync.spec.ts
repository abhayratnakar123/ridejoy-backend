import { farmEvent } from './calendar-sync.service';
import { buildCalendar, datesToRanges, parseBusyRanges } from './ical';
import { isPrivateAddress, normalizeFeedUrl } from './feed-url';

// Shapes copied from what each platform actually exports.
const AIRBNB = [
  'BEGIN:VCALENDAR',
  'PRODID;X-RICAL-TZSOURCE=TZINFO:-//Airbnb Inc//Hosting Calendar 1.0//EN',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'DTEND;VALUE=DATE:20261204',
  'DTSTART;VALUE=DATE:20261201',
  'UID:1418fb94e984-3a4bd2a1d1c8d7f3@airbnb.com',
  'DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/',
  ' details/HM123\\nPhone Number (Last 4 Digits): 1234',
  'SUMMARY:Reserved',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTEND;VALUE=DATE:20261226',
  'DTSTART;VALUE=DATE:20261224',
  'UID:abc@airbnb.com',
  'SUMMARY:Airbnb (Not available)',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const GOOGLE_TIMED = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'DTSTART;TZID=America/New_York:20261210T150000',
  'DTEND;TZID=America/New_York:20261212T110000',
  'UID:g1@google.com',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261215T000000Z',
  'DTEND:20261216T000000Z',
  'UID:g2@google.com',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261220',
  'UID:free@google.com',
  'TRANSP:TRANSPARENT',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261221',
  'UID:gone@google.com',
  'STATUS:CANCELLED',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261222',
  'UID:oneday@google.com',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\n');

describe('reading other calendars', () => {
  it('reads Airbnb reservations and blocks (end date is checkout)', () => {
    expect(parseBusyRanges(AIRBNB)).toEqual([
      {
        start: '2026-12-01',
        end: '2026-12-04',
        uid: '1418fb94e984-3a4bd2a1d1c8d7f3@airbnb.com',
      },
      { start: '2026-12-24', end: '2026-12-26', uid: 'abc@airbnb.com' },
    ]);
  });

  it('blocks every date a timed event touches, skips free and cancelled ones', () => {
    expect(parseBusyRanges(GOOGLE_TIMED).map((r) => [r.start, r.end])).toEqual([
      ['2026-12-10', '2026-12-13'],
      ['2026-12-15', '2026-12-16'],
      ['2026-12-22', '2026-12-23'],
    ]);
  });

  it('ignores junk without failing', () => {
    expect(parseBusyRanges('<html>not a calendar</html>')).toEqual([]);
  });
});

describe('publishing ours', () => {
  it('turns dates into runs', () => {
    expect(
      datesToRanges(['2026-12-03', '2026-12-01', '2026-12-02', '2026-12-05']),
    ).toEqual([
      { start: '2026-12-01', end: '2026-12-04' },
      { start: '2026-12-05', end: '2026-12-06' },
    ]);
  });

  it('writes a calendar Airbnb can read back', () => {
    const ics = buildCalendar(
      'RideJoy: Bedded Stalls',
      [
        {
          start: '2026-12-01',
          end: '2026-12-04',
          uid: 'b1@ridejoy.com',
          summary: 'Booked on RideJoy',
        },
      ],
      new Date('2026-11-21T12:00:00Z'),
    );
    expect(ics).toContain('DTSTART;VALUE=DATE:20261201');
    expect(ics).toContain('DTEND;VALUE=DATE:20261204');
    expect(ics).not.toMatch(/guest|phone|email/i);
    expect(parseBusyRanges(ics)).toEqual([
      { start: '2026-12-01', end: '2026-12-04', uid: 'b1@ridejoy.com' },
    ]);
  });
});

describe('calendar links hosts paste', () => {
  it('accepts webcal and https, rejects others', () => {
    expect(
      normalizeFeedUrl('webcal://p01-calendars.icloud.com/x.ics').protocol,
    ).toBe('https:');
    expect(() => normalizeFeedUrl('ftp://example.com/x.ics')).toThrow();
    expect(() => normalizeFeedUrl('not a link')).toThrow();
  });

  it('never fetches our own network', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.5',
      '172.20.1.1',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
    ]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ['54.230.1.1', '2a03:2880:f12f::1']) {
      expect(isPrivateAddress(ip)).toBe(false);
    }
  });
});

describe('the farm-wide calendar', () => {
  it('says what was booked and how much, never who', () => {
    expect(
      farmEvent({
        id: 'b1',
        check_in: '2026-12-01',
        check_out: '2026-12-03',
        status: 'awaiting_host',
        units: 2,
        guests: 1,
        horses: 2,
        slot: null,
        title: 'Covered Stalls at Joy Farm',
        units_total: 10,
      }),
    ).toEqual({
      start: '2026-12-01',
      end: '2026-12-03',
      uid: 'booking-b1@ridejoy.com',
      summary:
        'Request: Covered Stalls at Joy Farm (2 of 10, 2 horses, 1 guest)',
    });
  });

  it('gives a same-day experience its one day', () => {
    const e = farmEvent({
      id: 'b2',
      check_in: '2026-12-05',
      check_out: '2026-12-05',
      status: 'confirmed',
      units: 1,
      guests: 3,
      horses: 0,
      slot: '09:00',
      title: 'Sunset Trail Ride',
      units_total: 1,
    });
    expect([e.start, e.end, e.summary]).toEqual([
      '2026-12-05',
      '2026-12-06',
      'Sunset Trail Ride (3 guests, at 09:00)',
    ]);
  });
});
