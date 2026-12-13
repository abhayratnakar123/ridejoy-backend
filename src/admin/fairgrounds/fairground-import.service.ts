import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Fairground } from '../../fairgrounds/entities/fairground.entity';
import { ARENA_KINDS, ArenaKind, FairgroundArena } from '../../fairgrounds/entities/fairground-arena.entity';
import { FairgroundEvent } from '../../fairgrounds/entities/fairground-event.entity';
import { toStateCode, US_STATE_NAMES } from '../../parks/us-states';
import { fairgroundSlug } from '../../sync/osm/fairground-helpers';
import { AuditLogService } from '../audit/audit-log.service';
import {
  buildTemplate,
  ImportReport,
  ImportRowResult,
  missingColumns,
  readWorkbook,
  report,
  SheetRow,
  SheetTab,
  tidyEmail,
  tidyPhone,
  tidyUrl,
  tidyZip,
  toCoordinate,
  toIsoDate,
  yesNo,
} from '../imports/spreadsheet';

/**
 * Columns of the fairgrounds sheet. The first name of each is the template's;
 * the rest are accepted spellings. The client's original sheet (First Name …
 * Notes) is a subset, so it keeps importing unchanged.
 */
const COLUMNS = {
  name: ['Facility Name', 'Fairground Name', 'Name'],
  address: ['Address', 'Street Address'],
  city: ['City'],
  county: ['County'],
  state: ['State'],
  zip: ['Zip', 'ZIP Code', 'Postal Code'],
  lat: ['Latitude', 'Lat'],
  lng: ['Longitude', 'Lng', 'Lon'],
  description: ['Description', 'About'],
  email: ['Email', 'E-mail'],
  facebook: ['Facebook', 'Facebook URL'],
  phone: ['Phone', 'Phone Number'],
  website: ['Web Address', 'Website', 'URL'],
  bookingUrl: ['Booking Link', 'Booking URL'],
  bookingContact: ['Booking Contact'],
  officeHours: ['Office Hours'],
  firstName: ['First Name', 'Contact First Name'],
  lastName: ['Last Name', 'Contact Last Name'],
  stateFair: ['State Fair', 'State Fairgrounds'],
  publish: ['Publish', 'Published'],
  notes: ['Notes'],
};

const ARENA_COLUMNS = {
  fairground: ['Facility Name', 'Fairground Name', 'Fairground'],
  state: ['State'],
  name: ['Arena Name', 'Arena'],
  kind: ['Type', 'Arena Type', 'Kind'],
  length: ['Length (ft)', 'Length'],
  width: ['Width (ft)', 'Width'],
  footing: ['Footing'],
  lighted: ['Lighted', 'Lights'],
  seating: ['Seats', 'Seating'],
  notes: ['Notes'],
};

const EVENT_COLUMNS = {
  fairground: ['Facility Name', 'Fairground Name', 'Fairground'],
  state: ['State'],
  name: ['Event Name', 'Event'],
  startsOn: ['Starts', 'Start Date', 'Starts On'],
  endsOn: ['Ends', 'End Date', 'Ends On'],
  discipline: ['Discipline', 'Type'],
  url: ['Event Link', 'Link', 'URL'],
  description: ['Details', 'Description'],
};

/** Rows within this distance of an existing fairground may be that fairground. */
const SAME_PLACE_METERS = 500;

/** The template's own example rows, which people forget to delete. */
const EXAMPLE_FAIRGROUND = 'example county fairgrounds';
const EXAMPLE_ARENA = 'main show arena';
const EXAMPLE_EVENT = 'summer classic horse show';
const EXAMPLE_NOTE = 'Example row from the template — skipped. Delete it from your sheet.';

/** Words every fairground name shares; they say nothing about which one it is. */
const GENERIC_WORDS = new Set([
  'the', 'and', 'of', 'county', 'state', 'fair', 'fairs', 'fairground', 'fairgrounds', 'grounds',
  'event', 'events', 'center', 'centre', 'expo', 'exposition', 'park', 'arena', 'complex', 'facility',
]);

function distinctiveWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/fair\s*grounds?/g, 'fairgrounds')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1 && !GENERIC_WORDS.has(w)),
  );
}

/**
 * Two nearby fairgrounds are the same one only if their names share a
 * distinctive word: "Arizona State Fairgrounds" ≈ "Arizona State Fair", but
 * "Test Fairgrounds" next door to "Example County Fairgrounds" is not.
 */
export function namesAgree(a: string, b: string): boolean {
  const wa = distinctiveWords(a);
  const wb = distinctiveWords(b);
  if (wa.size === 0 || wb.size === 0) return false;
  for (const w of wa) if (wb.has(w)) return true;
  return false;
}

interface Parsed {
  name: string;
  state: string;
  fields: Partial<Fairground>;
  /** The row's own Publish column; null means "use the upload's setting". */
  publish: boolean | null;
}

interface Actor {
  adminUserId: string;
  ipAddress: string | null;
}

/** Where a fairground from the Data tab ended up, for its arenas and events. */
interface Resolved {
  /** Null in a preview of a fairground that would be created. */
  id: string | null;
  name: string;
}

const intOrNull = (raw: string) => {
  const n = Number(raw.replace(/[, ]/g, ''));
  return raw.trim() && Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * Bulk-adds fairgrounds — with their arenas and events — from a spreadsheet.
 *
 * Every upload is previewed first; committing applies only the rows that
 * passed. Data-tab rows that match a fairground already listed (same name and
 * state, or within 500 m) only fill its empty fields, and arenas/events
 * already there are skipped — an import never overwrites or duplicates.
 */
@Injectable()
export class FairgroundImportService {
  constructor(
    @InjectRepository(Fairground) private readonly fairgrounds: Repository<Fairground>,
    @InjectRepository(FairgroundArena) private readonly arenas: Repository<FairgroundArena>,
    @InjectRepository(FairgroundEvent) private readonly events: Repository<FairgroundEvent>,
    private readonly audit: AuditLogService,
  ) {}

  template() {
    const headers = [
      'First Name', 'Last Name', 'Facility Name', 'Address', 'City', 'State', 'Zip',
      'Latitude', 'Longitude', 'Email', 'Facebook', 'Phone', 'Web Address', 'Notes',
      'County', 'Description', 'Booking Link', 'Booking Contact', 'Office Hours', 'State Fair', 'Publish',
    ];
    const year = new Date().getUTCFullYear() + 1;
    return buildTemplate(
      'ridejoy-fairgrounds-template.xlsx',
      headers,
      [[
        'Jane', 'Doe', 'Example County Fairgrounds', '123 Fair St', 'Madison', 'WI', '53704',
        43.0731, -89.4012, 'office@examplefair.org', 'https://www.facebook.com/examplefair', '(608) 555-0100', 'examplefair.org', '',
        'Dane', 'Barns for 200 horses and two lighted show rings.', 'https://examplefair.org/rentals', 'Fair office, (608) 555-0101',
        'Mon–Fri 8am–4:30pm', 'No', 'No',
      ]],
      [
        ['Before you start', 'Row 2 of each tab is an example. Replace it or delete it — otherwise it is imported too.'],
        ['', ''],
        ['DATA TAB', 'One row per fairground.'],
        ['Facility Name (required)', 'The fairground name as travelers should see it.'],
        ['State (required)', 'Two-letter code, e.g. WI.'],
        ['Latitude / Longitude', 'Decimal degrees, e.g. 43.0731 and -89.4012. Rows without them import with no map pin and stay hidden.'],
        ['Address, City, County, Zip', 'ZIPs that lost their leading zero in Excel are fixed.'],
        ['Description', 'What riders should know: the grounds, the barns, the shows it hosts.'],
        ['Phone', '10-digit numbers are formatted as (555) 555-0100. Put an extension in Notes as "EXT 123".'],
        ['Email, Facebook, Web Address', 'Contact details.'],
        ['Booking Link, Booking Contact, Office Hours', 'How to book the grounds. If Booking Contact is blank, First/Last Name is used.'],
        ['State Fair', 'Yes if it hosts its state’s fair.'],
        ['Publish', 'Yes to show it to travelers right away (needs a map pin). Blank uses the option chosen when uploading.'],
        ['Notes', '"EXT 123" is added to the phone number.'],
        ['', ''],
        ['ARENAS TAB', 'One row per arena. Facility Name + State must match a fairground on the Data tab or one already listed.'],
        ['Type', 'Indoor, Outdoor or Covered.'],
        ['Length (ft), Width (ft), Seats', 'Whole numbers.'],
        ['Lighted', 'Yes or No.'],
        ['', ''],
        ['EVENTS TAB', 'One row per event. Facility Name + State as on the Arenas tab.'],
        ['Starts, Ends', 'Dates, e.g. 2027-07-14 or 7/14/2027. One-day events: same date in both.'],
        ['', ''],
        ['How it imports', 'Upload in Admin → Fairgrounds → Import from spreadsheet. You see a preview first. Fairgrounds already listed are only filled in, never overwritten; arenas and events already there are skipped. Photos are added in the fairground editor.'],
      ],
      [
        {
          name: 'Arenas',
          headers: ['Facility Name', 'State', 'Arena Name', 'Type', 'Length (ft)', 'Width (ft)', 'Footing', 'Lighted', 'Seats', 'Notes'],
          examples: [['Example County Fairgrounds', 'WI', 'Main show arena', 'Outdoor', 300, 150, 'Sand', 'Yes', 1200, '']],
        },
        {
          name: 'Events',
          headers: ['Facility Name', 'State', 'Event Name', 'Starts', 'Ends', 'Discipline', 'Event Link', 'Details'],
          examples: [['Example County Fairgrounds', 'WI', 'Summer Classic Horse Show', `${year}-07-14`, `${year}-07-16`, 'Hunter/Jumper', 'https://examplefair.org/shows', '']],
        },
      ],
    );
  }

  private parseRow(row: SheetRow, messages: string[]): Parsed | null {
    const name = row.get(...COLUMNS.name).replace(/\s+/g, ' ').trim();
    if (!name) {
      messages.push('Facility Name is empty');
      return null;
    }
    const rawState = row.get(...COLUMNS.state);
    const state = rawState ? toStateCode(rawState) : '';
    if (!US_STATE_NAMES[state]) {
      messages.push(rawState ? `"${rawState}" isn't a US state` : 'State is empty');
      return null;
    }

    const fields: Partial<Fairground> = { name, state };
    const lat = toCoordinate(row.get(...COLUMNS.lat), -90, 90);
    const lng = toCoordinate(row.get(...COLUMNS.lng), -180, 180);
    if (lat !== null && lng !== null) fields.location = { lat, lng };
    else if (row.get(...COLUMNS.lat) || row.get(...COLUMNS.lng)) messages.push('Latitude/Longitude unreadable, no map pin');
    else messages.push('No latitude/longitude, no map pin');

    const text = (cols: string[], max: number) => {
      const v = row.get(...cols);
      return v ? v.slice(0, max) : undefined;
    };
    const url = (cols: string[], label: string) => {
      const raw = row.get(...cols);
      const u = tidyUrl(raw);
      if (raw && !u) messages.push(`${label} "${raw.slice(0, 40)}" isn't a link, ignored`);
      return u ?? undefined;
    };

    fields.streetAddress = text(COLUMNS.address, 512);
    fields.city = text(COLUMNS.city, 128);
    fields.county = text(COLUMNS.county, 128)?.replace(/\s+county$/i, '');
    fields.description = text(COLUMNS.description, 20000);
    fields.officeHours = text(COLUMNS.officeHours, 4000);

    const rawZip = row.get(...COLUMNS.zip);
    const zip = tidyZip(rawZip);
    if (zip) fields.zip = zip;
    else if (rawZip) messages.push(`Zip "${rawZip}" ignored`);

    const rawEmail = row.get(...COLUMNS.email);
    const email = tidyEmail(rawEmail);
    if (email) fields.email = email;
    else if (rawEmail) messages.push(`Email "${rawEmail}" ignored`);

    const notes = row.get(...COLUMNS.notes);
    const ext = notes.match(/\b(?:ext\.?|extension|x)\s*(\d{1,6})\b/i)?.[1];
    const phone = tidyPhone(row.get(...COLUMNS.phone));
    if (phone) fields.phone = (ext ? `${phone} ext. ${ext}` : phone).slice(0, 64);
    // Free-text notes have no field; say so rather than drop them silently.
    if (notes && !ext) messages.push(`Notes "${notes.slice(0, 60)}" not imported`);

    fields.facebookUrl = url(COLUMNS.facebook, 'Facebook');
    fields.websiteUrl = url(COLUMNS.website, 'Web Address');
    fields.bookingUrl = url(COLUMNS.bookingUrl, 'Booking Link');

    const contact =
      row.get(...COLUMNS.bookingContact) ||
      [row.get(...COLUMNS.firstName), row.get(...COLUMNS.lastName)].filter(Boolean).join(' ');
    if (contact) fields.bookingContact = contact.slice(0, 256);

    const stateFair = yesNo(row.get(...COLUMNS.stateFair));
    if (stateFair !== null) fields.isStateFair = stateFair;

    for (const k of Object.keys(fields) as (keyof Fairground)[]) if (fields[k] === undefined) delete fields[k];
    return { name, state, fields, publish: yesNo(row.get(...COLUMNS.publish)) };
  }

  /**
   * The existing fairground this row describes — same name and state, or
   * nearby with a name that agrees — plus a nearby one that doesn't agree,
   * worth a warning but not a match.
   */
  private async findExisting(p: Parsed): Promise<{ match: Fairground | null; neighbour: Fairground | null }> {
    const bySlug = await this.fairgrounds.findOne({ where: { slug: fairgroundSlug(p.name, p.state) } });
    if (bySlug) return { match: bySlug, neighbour: null };
    const loc = p.fields.location;
    if (!loc) return { match: null, neighbour: null };
    const nearby = await this.fairgrounds
      .createQueryBuilder('f')
      .where('f.location IS NOT NULL')
      .andWhere('ST_DWithin(f.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :m)', {
        lat: loc.lat,
        lng: loc.lng,
        m: SAME_PLACE_METERS,
      })
      .getMany();
    const match = nearby.find((f) => namesAgree(f.name, p.name)) ?? null;
    return { match, neighbour: match ? null : (nearby[0] ?? null) };
  }

  /**
   * The fairground an Arenas/Events row names: one from this upload's Data
   * tab first (it may not exist yet in a preview), else one already listed.
   */
  private async resolveFairground(
    row: SheetRow,
    cols: { fairground: string[]; state: string[] },
    fromUpload: Map<string, Resolved>,
    messages: string[],
  ): Promise<Resolved | null> {
    const name = row.get(...cols.fairground).replace(/\s+/g, ' ').trim();
    const rawState = row.get(...cols.state);
    const state = rawState ? toStateCode(rawState) : '';
    if (!name || !US_STATE_NAMES[state]) {
      messages.push('Facility Name and State are needed to know which fairground this is');
      return null;
    }
    const slug = fairgroundSlug(name, state);
    const local = fromUpload.get(slug);
    if (local) return local;
    const existing = await this.fairgrounds.findOne({ where: { slug } });
    if (existing) return { id: existing.id, name: existing.name };
    messages.push(`No fairground "${name}" in ${state} — add it on the Data tab`);
    return null;
  }

  private async importArenas(
    tab: SheetTab,
    fromUpload: Map<string, Resolved>,
    commit: boolean,
  ): Promise<ImportRowResult[]> {
    const results: ImportRowResult[] = [];
    const claimed = new Set<string>();
    for (const row of tab.rows) {
      const messages: string[] = [];
      const label = row.get(...ARENA_COLUMNS.name) || '—';
      if (
        row.get(...ARENA_COLUMNS.fairground).toLowerCase().trim() === EXAMPLE_FAIRGROUND &&
        label.toLowerCase() === EXAMPLE_ARENA
      ) {
        results.push({ sheet: tab.name, row: row.rowNumber, name: label, action: 'skip', messages: [EXAMPLE_NOTE] });
        continue;
      }
      const fg = await this.resolveFairground(row, ARENA_COLUMNS, fromUpload, messages);
      const name = row.get(...ARENA_COLUMNS.name).slice(0, 256);
      if (!name) messages.push('Arena Name is empty');
      const rawKind = row.get(...ARENA_COLUMNS.kind).toLowerCase();
      const kind = (ARENA_KINDS as string[]).includes(rawKind) ? (rawKind as ArenaKind) : rawKind ? null : 'outdoor';
      if (kind === null) messages.push(`Type "${rawKind}" must be Indoor, Outdoor or Covered`);
      if (!fg || !name || kind === null) {
        results.push({ sheet: tab.name, row: row.rowNumber, name: label, action: 'error', messages });
        continue;
      }
      const display = `${name} · ${fg.name}`;
      const key = `${fg.id ?? fg.name}|${name.toLowerCase()}`;
      const already =
        claimed.has(key) ||
        (fg.id !== null &&
          (await this.arenas
            .createQueryBuilder('a')
            .where('a.fairground_id = :id AND LOWER(a.name) = :name', { id: fg.id, name: name.toLowerCase() })
            .getCount()) > 0);
      if (already) {
        results.push({ sheet: tab.name, row: row.rowNumber, name: display, action: 'skip', messages: ['Arena already listed'] });
        continue;
      }
      claimed.add(key);

      const fields: Partial<FairgroundArena> = {
        name,
        kind,
        lengthFt: intOrNull(row.get(...ARENA_COLUMNS.length)),
        widthFt: intOrNull(row.get(...ARENA_COLUMNS.width)),
        footing: row.get(...ARENA_COLUMNS.footing).slice(0, 128) || null,
        lighted: yesNo(row.get(...ARENA_COLUMNS.lighted)) ?? false,
        seating: intOrNull(row.get(...ARENA_COLUMNS.seating)),
        notes: row.get(...ARENA_COLUMNS.notes).slice(0, 4000) || null,
      };
      for (const [col, val, cols] of [
        ['Length', fields.lengthFt, ARENA_COLUMNS.length],
        ['Width', fields.widthFt, ARENA_COLUMNS.width],
        ['Seats', fields.seating, ARENA_COLUMNS.seating],
      ] as const) {
        if (val === null && row.get(...cols)) messages.push(`${col} "${row.get(...cols)}" isn't a whole number, ignored`);
      }

      let id: string | undefined;
      if (commit && fg.id) {
        const order = await this.arenas.count({ where: { fairgroundId: fg.id } });
        id = (await this.arenas.save(this.arenas.create({ ...fields, fairgroundId: fg.id, sortOrder: order }))).id;
      }
      results.push({ sheet: tab.name, row: row.rowNumber, name: display, action: 'create', id, messages });
    }
    return results;
  }

  private async importEvents(
    tab: SheetTab,
    fromUpload: Map<string, Resolved>,
    commit: boolean,
  ): Promise<ImportRowResult[]> {
    const results: ImportRowResult[] = [];
    const claimed = new Set<string>();
    for (const row of tab.rows) {
      const messages: string[] = [];
      const label = row.get(...EVENT_COLUMNS.name) || '—';
      if (
        row.get(...EVENT_COLUMNS.fairground).toLowerCase().trim() === EXAMPLE_FAIRGROUND &&
        label.toLowerCase() === EXAMPLE_EVENT
      ) {
        results.push({ sheet: tab.name, row: row.rowNumber, name: label, action: 'skip', messages: [EXAMPLE_NOTE] });
        continue;
      }
      const fg = await this.resolveFairground(row, EVENT_COLUMNS, fromUpload, messages);
      const name = row.get(...EVENT_COLUMNS.name).slice(0, 256);
      if (!name) messages.push('Event Name is empty');
      const startsOn = toIsoDate(row.get(...EVENT_COLUMNS.startsOn));
      const endsOn = toIsoDate(row.get(...EVENT_COLUMNS.endsOn)) ?? startsOn;
      if (!startsOn) messages.push('Starts must be a date, e.g. 2027-07-14 or 7/14/2027');
      if (startsOn && endsOn && endsOn < startsOn) messages.push('Ends is before Starts');
      if (!fg || !name || !startsOn || !endsOn || endsOn < startsOn) {
        results.push({ sheet: tab.name, row: row.rowNumber, name: label, action: 'error', messages });
        continue;
      }
      const display = `${name} · ${fg.name}`;
      const key = `${fg.id ?? fg.name}|${name.toLowerCase()}|${startsOn}`;
      const already =
        claimed.has(key) ||
        (fg.id !== null &&
          (await this.events
            .createQueryBuilder('e')
            .where('e.fairground_id = :id AND LOWER(e.name) = :name AND e.starts_on = :startsOn', {
              id: fg.id,
              name: name.toLowerCase(),
              startsOn,
            })
            .getCount()) > 0);
      if (already) {
        results.push({ sheet: tab.name, row: row.rowNumber, name: display, action: 'skip', messages: ['Event already listed'] });
        continue;
      }
      claimed.add(key);

      const rawUrl = row.get(...EVENT_COLUMNS.url);
      const url = tidyUrl(rawUrl);
      if (rawUrl && !url) messages.push(`Event Link "${rawUrl.slice(0, 40)}" isn't a link, ignored`);
      if (endsOn < new Date().toISOString().slice(0, 10)) messages.push('Already over, so travelers won’t see it');

      let id: string | undefined;
      if (commit && fg.id) {
        id = (
          await this.events.save(
            this.events.create({
              fairgroundId: fg.id,
              name,
              startsOn,
              endsOn,
              discipline: row.get(...EVENT_COLUMNS.discipline).slice(0, 128) || null,
              url,
              description: row.get(...EVENT_COLUMNS.description).slice(0, 8000) || null,
              isActive: true,
            }),
          )
        ).id;
      }
      results.push({ sheet: tab.name, row: row.rowNumber, name: display, action: 'create', id, messages });
    }
    return results;
  }

  async run(
    file: Express.Multer.File | undefined,
    opts: { commit: boolean; publish: boolean },
    actor: Actor,
  ): Promise<ImportReport> {
    const wb = readWorkbook(file);
    const { headers, rows } = wb.first;
    const missing = missingColumns(headers, [COLUMNS.name, COLUMNS.state]);
    if (missing.length) {
      throw new BadRequestException(
        `The sheet is missing the column${missing.length > 1 ? 's' : ''} ${missing.map((m) => `"${m}"`).join(', ')}. Download the template to see the expected columns.`,
      );
    }

    const results: ImportRowResult[] = [];
    // Slugs claimed earlier in this upload, so two rows don't both create one fairground.
    const seen = new Map<string, number>();
    // Existing fairground id → the row that already matched it.
    const matched = new Map<string, number>();
    // Every Data-tab fairground by slug, for the Arenas and Events tabs.
    const fromUpload = new Map<string, Resolved>();

    for (const row of rows) {
      const messages: string[] = [];
      const parsed = this.parseRow(row, messages);
      if (!parsed) {
        results.push({ sheet: wb.first.name, row: row.rowNumber, name: row.get(...COLUMNS.name) || '—', action: 'error', messages });
        continue;
      }
      if (parsed.name.toLowerCase() === EXAMPLE_FAIRGROUND) {
        results.push({ sheet: wb.first.name, row: row.rowNumber, name: parsed.name, action: 'skip', messages: [EXAMPLE_NOTE] });
        continue;
      }
      const slug = fairgroundSlug(parsed.name, parsed.state);
      const dupeOf = seen.get(slug);
      if (dupeOf !== undefined) {
        results.push({ sheet: wb.first.name, row: row.rowNumber, name: parsed.name, action: 'skip', messages: [`Same fairground as row ${dupeOf}`] });
        continue;
      }
      seen.set(slug, row.rowNumber);

      const { match: existing, neighbour } = await this.findExisting(parsed);
      if (neighbour) messages.push(`Near "${neighbour.name}" — check it isn't the same place`);
      if (existing) fromUpload.set(slug, { id: existing.id, name: existing.name });
      // Two rows of one sheet can describe the same grounds (a county fair
      // held at the state fairgrounds); only the first fills it in.
      const filledBy = existing ? matched.get(existing.id) : undefined;
      if (existing && filledBy !== undefined) {
        results.push({
          sheet: wb.first.name,
          row: row.rowNumber,
          name: parsed.name,
          action: 'skip',
          id: existing.id,
          messages: [`Same place as row ${filledBy} ("${existing.name}")`],
        });
        continue;
      }
      if (existing) {
        matched.set(existing.id, row.rowNumber);
        // Fill only what's empty; never overwrite an admin's or a source's data.
        const fill: Partial<Fairground> = {};
        for (const [key, value] of Object.entries(parsed.fields) as [keyof Fairground, unknown][]) {
          if (key === 'name' || key === 'state' || value === null || value === undefined) continue;
          const cur = existing[key];
          const empty = cur === null || cur === undefined || cur === '' || (cur === false && value === true);
          if (empty) (fill as Record<string, unknown>)[key] = value;
        }
        if (Object.keys(fill).length === 0) {
          results.push({ sheet: wb.first.name, row: row.rowNumber, name: parsed.name, action: 'skip', id: existing.id, messages: [`Already listed as "${existing.name}", nothing new`] });
          continue;
        }
        if (opts.commit) await this.fairgrounds.update({ id: existing.id }, fill as Parameters<typeof this.fairgrounds.update>[1]);
        results.push({
          sheet: wb.first.name,
          row: row.rowNumber,
          name: parsed.name,
          action: 'update',
          id: existing.id,
          messages: [`Fills ${Object.keys(fill).join(', ')} on "${existing.name}"`, ...messages],
        });
        continue;
      }

      const publish = (parsed.publish ?? opts.publish) && Boolean(parsed.fields.location);
      if ((parsed.publish ?? opts.publish) && !parsed.fields.location) messages.push('Stays hidden: no map pin to publish with');
      let id: string | undefined;
      if (opts.commit) {
        let unique = slug;
        for (let n = 2; await this.fairgrounds.exists({ where: { slug: unique } }); n++) unique = `${slug}-${n}`;
        const saved = await this.fairgrounds.save(
          this.fairgrounds.create({ ...parsed.fields, slug: unique, source: 'spreadsheet', published: publish }),
        );
        id = saved.id;
      }
      fromUpload.set(slug, { id: id ?? null, name: parsed.name });
      results.push({ sheet: wb.first.name, row: row.rowNumber, name: parsed.name, action: 'create', id, messages });
    }

    const arenasTab = wb.tab('Arenas');
    if (arenasTab) results.push(...(await this.importArenas(arenasTab, fromUpload, opts.commit)));
    const eventsTab = wb.tab('Events');
    if (eventsTab) results.push(...(await this.importEvents(eventsTab, fromUpload, opts.commit)));

    const out = report(opts.commit, results);
    if (opts.commit) {
      await this.audit.write({
        adminUserId: actor.adminUserId,
        action: 'admin.fairgrounds.spreadsheet_import',
        targetType: 'fairground',
        payload: { file: file?.originalname, counts: out.counts, publish: opts.publish },
        ipAddress: actor.ipAddress ?? undefined,
      });
    }
    return out;
  }
}
