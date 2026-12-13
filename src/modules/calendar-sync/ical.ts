/**
 * Just enough iCalendar (RFC 5545) for availability sync with Airbnb, VRBO,
 * Hipcamp and Google Calendar: read their busy dates, write ours.
 *
 * Only whole days matter here. RideJoy books nights and day experiences, so a
 * timed event blocks every calendar date it touches.
 */

export interface BusyRange {
  /** First busy date, YYYY-MM-DD. */
  start: string;
  /** First free date after the range (exclusive), YYYY-MM-DD. */
  end: string;
  uid: string;
}

const DAY = 86_400_000;

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY)
    .toISOString()
    .slice(0, 10);
}

/** Undo line folding: a line starting with a space or tab continues the previous one. */
function unfold(text: string): string[] {
  return text
    .replace(/\r\n|\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
}

/** `DTSTART;TZID=America/Denver:20261124T150000` → { params, value }. */
function splitProp(line: string): {
  name: string;
  params: string;
  value: string;
} {
  const colon = line.indexOf(':');
  if (colon < 0) return { name: line.toUpperCase(), params: '', value: '' };
  const head = line.slice(0, colon);
  const semi = head.indexOf(';');
  return {
    name: (semi < 0 ? head : head.slice(0, semi)).toUpperCase(),
    params: semi < 0 ? '' : head.slice(semi + 1).toUpperCase(),
    value: line.slice(colon + 1).trim(),
  };
}

/** The calendar date a DTSTART/DTEND value falls on, plus whether it had a time. */
function toDate(
  value: string,
): { date: string; timed: boolean; midnight: boolean } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(
    value,
  );
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return { date, timed: false, midnight: true };
  return { date, timed: true, midnight: m[4] === '00' && m[5] === '00' };
}

/**
 * Busy ranges from an .ics document. Cancelled and "free" (transparent)
 * events are ignored. Recurring rules aren't expanded: booking platforms
 * export each reservation as its own event, which is what we sync.
 */
export function parseBusyRanges(ics: string): BusyRange[] {
  const out: BusyRange[] = [];
  let inEvent = false;
  let ev: Record<string, string> = {};
  let n = 0;
  for (const raw of unfold(ics)) {
    const line = raw.trimEnd();
    if (/^BEGIN:VEVENT$/i.test(line)) {
      inEvent = true;
      ev = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(line)) {
      inEvent = false;
      n += 1;
      if ((ev.STATUS ?? '').toUpperCase() === 'CANCELLED') continue;
      if ((ev.TRANSP ?? '').toUpperCase() === 'TRANSPARENT') continue;
      const s = ev.DTSTART ? toDate(ev.DTSTART) : null;
      if (!s) continue;
      const e = ev.DTEND ? toDate(ev.DTEND) : null;
      let end: string;
      if (!e) {
        // No end: an all-day event lasts one day; a timed one blocks its date.
        end = addDays(s.date, 1);
      } else if (!e.timed || e.midnight) {
        end = e.date; // already exclusive
      } else {
        end = addDays(e.date, 1); // ends partway through that day
      }
      if (end <= s.date) end = addDays(s.date, 1);
      out.push({
        start: s.date,
        end,
        uid: (ev.UID || `event-${n}`).slice(0, 255),
      });
      continue;
    }
    if (!inEvent) continue;
    const { name, value } = splitProp(line);
    if (
      ['DTSTART', 'DTEND', 'UID', 'STATUS', 'TRANSP'].includes(name) &&
      !(name in ev)
    ) {
      ev[name] = value;
    }
  }
  return out;
}

/** Sorted, de-duplicated dates → consecutive runs as [start, endExclusive). */
export function datesToRanges(
  dates: Iterable<string>,
): { start: string; end: string }[] {
  const sorted = Array.from(new Set(dates)).sort();
  const ranges: { start: string; end: string }[] = [];
  for (const d of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && last.end === d) last.end = addDays(d, 1);
    else ranges.push({ start: d, end: addDays(d, 1) });
  }
  return ranges;
}

function escapeText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/** Lines longer than 75 octets are folded, as the spec asks. */
function fold(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73)
    parts.push((i ? ' ' : '') + line.slice(i, i + 73));
  return parts.join('\r\n');
}

export interface ExportEvent {
  start: string;
  end: string;
  uid: string;
  summary: string;
}

/** An all-day-events calendar other platforms can import. */
export function buildCalendar(
  name: string,
  events: ExportEvent[],
  now = new Date(),
): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RideJoy//Calendar Sync//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${e.start.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${e.end.replace(/-/g, '')}`,
      `SUMMARY:${escapeText(e.summary)}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
