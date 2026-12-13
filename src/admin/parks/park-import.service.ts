import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { toStateCode, US_STATE_NAMES } from '../../parks/us-states';
import { AuditLogService } from '../audit/audit-log.service';
import {
  buildTemplate,
  ImportReport,
  ImportRowResult,
  missingColumns,
  readSheet,
  report,
  SheetRow,
  tidyUrl,
  toCoordinate,
  yesNo,
} from '../imports/spreadsheet';
import { NPS_CODE_PATTERN, PARK_CODE_PATTERN, RESERVED_PARK_CODES } from './dto/park.dto';

type Editorial = NonNullable<Park['xlEditorial']>;

/** Template columns, in order. `key` is how the importer reads each one. */
const COLUMNS = [
  { header: 'Park Code', key: 'code', help: 'Optional. Lowercase letters, numbers and hyphens, e.g. big-woods-sf. Leave blank to make one from the name. To add to an existing park, use its code.' },
  { header: 'Park Name', key: 'name', help: 'Required.' },
  { header: 'Designation', key: 'designation', help: 'e.g. State Park, National Forest.' },
  { header: 'States', key: 'states', help: 'Required. Two-letter codes, comma separated: WI or WI, MN.' },
  { header: 'Latitude', key: 'lat', help: 'Required for new parks. Decimal degrees, e.g. 45.1234.' },
  { header: 'Longitude', key: 'lng', help: 'Required for new parks. Decimal degrees, negative in the US, e.g. -93.5678.' },
  { header: 'Street Address', key: 'address', help: '' },
  { header: 'City', key: 'city', help: 'The town the park is in or nearest to, e.g. Nerstrand.' },
  { header: 'Description', key: 'description', help: '' },
  { header: 'Website', key: 'website', help: 'Official website.' },
  { header: 'Secondary Link', key: 'secondary', help: 'e.g. a trail map or reservations page.' },
  { header: 'Directions', key: 'directions', help: 'How to get there.' },
  { header: 'Directions Link', key: 'directionsUrl', help: '' },
  { header: 'Weather', key: 'weather', help: '' },
  { header: 'Horseback Riding', key: 'horseRiding', help: 'Yes or No.' },
  { header: 'Horse Camping', key: 'horseCamping', help: 'Yes or No.' },
  { header: 'Nearest Town', key: 'cityArea', help: 'e.g. Near Ely, MN.' },
  { header: 'Takeaway', key: 'takeaway', help: 'Editorial: one or two sentences on why ride here.' },
  { header: 'The Riding', key: 'riding', help: 'Editorial: trails, scenery, a day in the saddle.' },
  { header: 'Rideable Terrain', key: 'rideableTerrain', help: 'Editorial: footing, grades, water crossings.' },
  { header: 'Trailer Parking', key: 'trailerParking', help: 'Editorial.' },
  { header: 'Arriving', key: 'arrival', help: 'Editorial.' },
  { header: 'Where to Stay', key: 'stay', help: 'Editorial.' },
  { header: 'Rules & Regulations', key: 'regulations', help: 'Editorial: Coggins, permits, weed-free hay.' },
  { header: 'Planning Tips', key: 'planning', help: 'Editorial.' },
  { header: 'Horses Provided', key: 'horsesProvided', help: 'Yes or No: guided rides or rental horses.' },
  { header: 'Publish', key: 'publish', help: 'Yes to show it to travelers once it has editorial. Default No.' },
] as const;

type Key = (typeof COLUMNS)[number]['key'];
const HEADER: Record<Key, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header])) as Record<Key, string>;

const EDITORIAL_KEYS = ['takeaway', 'riding', 'rideableTerrain', 'trailerParking', 'arrival', 'stay', 'regulations', 'planning', 'cityArea'] as const;

interface Parsed {
  code: string | null;
  name: string;
  states: string[];
  fields: Partial<Park>;
  editorial: Editorial;
}

interface Actor {
  adminUserId: string;
  ipAddress: string | null;
}

/** "Big Woods State Forest" + "MN" → "big-woods-state-forest-mn". */
function codeFrom(name: string, state: string): string {
  return `${name} ${state}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
}

/**
 * Adds parks from the client's filled-in template.
 *
 * Previewed first, then committed. A row whose code matches an existing park
 * only fills that park's empty fields; on an NPS park only RideJoy's own
 * fields (address, links, editorial), so an import never locks it from the sync.
 */
@Injectable()
export class ParkImportService {
  constructor(
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    private readonly audit: AuditLogService,
  ) {}

  template() {
    return buildTemplate(
      'ridejoy-parks-template.xlsx',
      COLUMNS.map((c) => c.header),
      [[
        '', 'Big Woods State Forest', 'State Forest', 'MN', 45.1234, -93.5678, '1 Forest Rd', 'Nerstrand',
        'Hardwood forest with marked bridle trails.', 'https://www.dnr.state.mn.us', '', 'Take MN-246 south from Northfield.', '',
        '', 'Yes', 'No', 'Near Northfield, MN', 'Quiet hardwood loops close to the Twin Cities.', 'About 14 miles of shared-use trail.',
        'Packed dirt, some roots.', 'Gravel lot fits 10 rigs.', '', '', 'Coggins required.', 'Best May to October.', 'No', 'No',
      ]],
      [
        ['Before you start', 'Row 2 of the Data tab is an example. Replace it with a real park or delete it — otherwise it is imported too.'],
        ['', ''],
        ['Column', 'What to put in it'],
        ...COLUMNS.map((c) => [c.header, c.help]),
        ['', ''],
        ['How it imports', 'Upload in Admin → Parks → Import from spreadsheet. You see a preview of every row first and nothing is saved until you press Import. A row whose Park Code already exists only fills that park’s empty fields.'],
      ],
    );
  }

  private parseRow(row: SheetRow, messages: string[]): Parsed | null {
    const name = row.get(HEADER.name, 'Name', 'Full Name').replace(/\s+/g, ' ').trim();
    const rawCode = row.get(HEADER.code, 'Code').trim().toLowerCase();
    const states = row
      .get(HEADER.states, 'State')
      .split(/[,;/\s]+/)
      .filter(Boolean)
      .map(toStateCode);
    if (!name && !rawCode) {
      messages.push('Park Name is empty');
      return null;
    }
    const bad = states.filter((s) => !US_STATE_NAMES[s]);
    if (bad.length) {
      messages.push(`Not US states: ${bad.join(', ')}`);
      return null;
    }

    const fields: Partial<Park> = {};
    const text = (key: Key, max: number) => {
      const v = row.get(HEADER[key]);
      return v ? v.slice(0, max) : undefined;
    };
    const url = (key: Key) => {
      const raw = row.get(HEADER[key]);
      const u = tidyUrl(raw);
      if (raw && !u) messages.push(`${HEADER[key]} "${raw.slice(0, 40)}" isn't a link, ignored`);
      return u ?? undefined;
    };

    if (name) fields.fullName = name.slice(0, 256);
    if (states.length) fields.states = states;
    const lat = toCoordinate(row.get(HEADER.lat, 'Lat'), -90, 90);
    const lng = toCoordinate(row.get(HEADER.lng, 'Lng', 'Lon'), -180, 180);
    if (lat !== null && lng !== null) fields.location = { lat, lng };
    fields.designation = text('designation', 64);
    fields.streetAddress = text('address', 512);
    fields.city = text('city', 128);
    fields.description = text('description', 20000);
    fields.xlPrimaryUrl = url('website');
    fields.xlSecondaryUrl = url('secondary');
    fields.directionsInfo = text('directions', 8000);
    fields.directionsUrl = url('directionsUrl');
    fields.weatherInfo = text('weather', 8000);
    const riding = yesNo(row.get(HEADER.horseRiding));
    if (riding !== null) fields.hasHorseActivity = riding;
    const camping = yesNo(row.get(HEADER.horseCamping));
    if (camping !== null) fields.hasHorseCamping = camping;
    const publish = yesNo(row.get(HEADER.publish));
    if (publish !== null) fields.xlApproved = publish;

    const editorial: Editorial = {};
    for (const key of EDITORIAL_KEYS) {
      const v = row.get(HEADER[key]);
      if (v) editorial[key] = v.slice(0, 8000);
    }
    const horses = yesNo(row.get(HEADER.horsesProvided));
    if (horses !== null) editorial.horsesProvided = horses;

    for (const k of Object.keys(fields) as (keyof Park)[]) if (fields[k] === undefined) delete fields[k];
    return { code: rawCode || null, name, states, fields, editorial };
  }

  private codeProblem(code: string): string | null {
    if (code.length < 3 || code.length > 32) return 'Park Code must be 3–32 characters';
    if (!PARK_CODE_PATTERN.test(code)) return 'Park Code: lowercase letters, numbers and single hyphens only';
    if (NPS_CODE_PATTERN.test(code)) return 'Four-letter Park Codes are reserved for NPS parks';
    if (RESERVED_PARK_CODES.has(code)) return `"${code}" is a reserved word`;
    return null;
  }

  async run(
    file: Express.Multer.File | undefined,
    opts: { commit: boolean },
    actor: Actor,
  ): Promise<ImportReport> {
    const { headers, rows } = readSheet(file);
    const missing = missingColumns(headers, [[HEADER.name, 'Name', 'Full Name'], [HEADER.states, 'State']]);
    if (missing.length) {
      throw new BadRequestException(
        `The sheet is missing the column${missing.length > 1 ? 's' : ''} ${missing.map((m) => `"${m}"`).join(', ')}. Download the template to see the expected columns.`,
      );
    }

    const results: ImportRowResult[] = [];
    const claimed = new Map<string, number>();

    for (const row of rows) {
      const messages: string[] = [];
      const p = this.parseRow(row, messages);
      if (!p) {
        results.push({ row: row.rowNumber, name: row.get(HEADER.name) || '—', action: 'error', messages });
        continue;
      }
      // The template's own example row, which people forget to delete.
      const loc = p.fields.location;
      if (p.name.toLowerCase() === 'big woods state forest' && loc?.lat === 45.1234 && loc?.lng === -93.5678) {
        results.push({
          row: row.rowNumber,
          name: p.name,
          action: 'skip',
          messages: ['Example row from the template — skipped. Delete it from your sheet.'],
        });
        continue;
      }

      const existing = p.code ? await this.parks.findOne({ where: { parkCode: p.code } }) : null;

      if (existing) {
        if (existing.archivedAt) {
          results.push({ row: row.rowNumber, name: existing.fullName, action: 'skip', id: existing.id, messages: ['Park is archived; restore it first'] });
          continue;
        }
        // Fill blanks only. On an NPS park, only fields the sync never writes.
        const npsOwned = new Set<string>(['fullName', 'designation', 'description', 'states', 'location', 'directionsInfo', 'directionsUrl', 'weatherInfo', 'hasHorseActivity', 'hasHorseCamping']);
        const fill: Partial<Park> = {};
        for (const [k, v] of Object.entries(p.fields) as [keyof Park, unknown][]) {
          if (existing.npsId && npsOwned.has(k)) continue;
          const cur = existing[k] as unknown;
          const empty = cur === null || cur === undefined || cur === '' || (Array.isArray(cur) && cur.length === 0);
          // Booleans default to false, so "Yes" in the sheet turns them on.
          if (empty || (typeof cur === 'boolean' && cur === false && v === true)) {
            (fill as Record<string, unknown>)[k] = v;
          }
        }
        const current = existing.xlEditorial ?? {};
        const editorialAdds = Object.fromEntries(
          Object.entries(p.editorial).filter(([k]) => current[k as keyof Editorial] === undefined || current[k as keyof Editorial] === ''),
        );
        if (Object.keys(editorialAdds).length) fill.xlEditorial = { ...current, ...editorialAdds };

        if (Object.keys(fill).length === 0) {
          results.push({ row: row.rowNumber, name: existing.fullName, action: 'skip', id: existing.id, messages: ['Nothing new for this park'] });
          continue;
        }
        if (opts.commit) await this.parks.update({ id: existing.id }, fill as Parameters<typeof this.parks.update>[1]);
        results.push({
          row: row.rowNumber,
          name: existing.fullName,
          action: 'update',
          id: existing.id,
          messages: [`Fills ${Object.keys(fill).join(', ')}`, ...messages],
        });
        continue;
      }

      // A new park.
      if (!p.name) messages.push('Park Name is empty');
      if (!p.states.length) messages.push('States is empty');
      if (!p.fields.location) messages.push('Latitude and Longitude are required for a new park');
      let code = p.code ?? codeFrom(p.name, p.states[0] ?? '');
      const codeError = this.codeProblem(code);
      if (p.code && codeError) messages.push(codeError);
      if (messages.some((m) => /required|empty|must|only|reserved/.test(m))) {
        results.push({ row: row.rowNumber, name: p.name || '—', action: 'error', messages });
        continue;
      }
      // Generated codes dodge clashes; a typed code that clashes was caught above as "existing".
      if (!p.code) {
        const base = code;
        for (let n = 2; claimed.has(code) || (await this.parks.exists({ where: { parkCode: code } })); n++) {
          code = `${base.slice(0, 29)}-${n}`;
        }
        messages.push(`Park Code "${code}" made from the name`);
      } else if (claimed.has(code)) {
        results.push({ row: row.rowNumber, name: p.name, action: 'skip', messages: [`Same Park Code as row ${claimed.get(code)}`] });
        continue;
      }
      claimed.set(code, row.rowNumber);

      let id: string | undefined;
      if (opts.commit) {
        const saved = await this.parks.save(
          this.parks.create({
            ...p.fields,
            parkCode: code,
            npsId: null,
            isActive: true,
            xlApproved: p.fields.xlApproved ?? false,
            xlEditorial: Object.keys(p.editorial).length ? p.editorial : null,
            manuallyManaged: true,
            managedAt: new Date(),
            managedBy: actor.adminUserId,
          }),
        );
        id = saved.id;
      }
      if (p.fields.xlApproved && !Object.keys(p.editorial).some((k) => k !== 'horsesProvided')) {
        messages.push('Publish is Yes but there is no editorial, so it stays hidden until editorial is added');
      }
      results.push({ row: row.rowNumber, name: p.name, action: 'create', id, messages });
    }

    const out = report(opts.commit, results);
    if (opts.commit) {
      await this.audit.write({
        adminUserId: actor.adminUserId,
        action: 'admin.parks.spreadsheet_import',
        targetType: 'park',
        payload: { file: file?.originalname, counts: out.counts },
        ipAddress: actor.ipAddress ?? undefined,
      });
    }
    return out;
  }
}
