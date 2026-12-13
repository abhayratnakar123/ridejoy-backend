import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { US_STATE_NAMES, toStateCode } from '../../parks/us-states';
import { AuditLogService } from '../audit/audit-log.service';
import {
  type BulkColumn,
  type BulkEditReport,
  type BulkEditRow,
  buildExport,
  bulkEditReport,
  bulkEditRules,
  diffRow,
  exportCells,
  exportHeaders,
  locationColumn,
  norm,
  readBulkEditSheet,
  textColumn,
  urlColumn,
  yesNoColumn,
} from '../imports/bulk-edit';
import {
  type AdminParksListQuery,
  AdminParksService,
  NPS_OWNED_FIELDS,
} from './admin-parks.service';

interface Actor {
  adminUserId: string;
  ipAddress: string | null;
}

type Editorial = NonNullable<Park['xlEditorial']>;
interface Patch {
  fields: Partial<Park>;
  /** Editorial keys to set; null removes the key. */
  editorial: { [K in keyof Editorial]?: Editorial[K] | null };
}

const field =
  <K extends keyof Park>(key: K) =>
  (patch: Patch, value: unknown) => {
    patch.fields[key] = value as Park[K];
  };
const editorial =
  <K extends keyof Editorial>(key: K) =>
  (patch: Patch, value: unknown) => {
    patch.editorial[key] = value as Editorial[K] | null;
  };
const ed = <K extends keyof Editorial>(p: Park, key: K) => p.xlEditorial?.[key];

const KEY = 'Park Code';

/** Header names match the parks import template, so a sheet reads the same either way. */
const COLUMNS: BulkColumn<Park, Patch>[] = [
  textColumn('Park Name', (p) => p.fullName, field('fullName'), {
    max: 256,
    required: true,
    aliases: ['Name', 'Full Name'],
  }),
  textColumn('Designation', (p) => p.designation, field('designation'), {
    max: 64,
  }),
  {
    headers: ['States'],
    aliases: [['State']],
    current: (p) => (p.states ?? []).join(', '),
    parse: (raw) => {
      const codes = [
        ...new Set(
          raw
            .split(/[,;/\s]+/)
            .filter(Boolean)
            .map(toStateCode),
        ),
      ];
      if (!codes.length)
        return { error: "States can't be empty; left as it was" };
      const bad = codes.filter((c) => !US_STATE_NAMES[c]);
      if (bad.length)
        return {
          error: `States: ${bad.join(', ')} aren't US states; left as it was`,
        };
      return { value: codes, display: codes.join(', ') };
    },
    apply: field('states'),
  },
  locationColumn((p) => p.location, field('location'), { required: true }),
  textColumn('Street Address', (p) => p.streetAddress, field('streetAddress'), {
    max: 512,
  }),
  textColumn('City', (p) => p.city, field('city'), { max: 128 }),
  textColumn('Description', (p) => p.description, field('description'), {
    max: 20000,
  }),
  urlColumn('Website', (p) => p.xlPrimaryUrl, field('xlPrimaryUrl')),
  urlColumn('Secondary Link', (p) => p.xlSecondaryUrl, field('xlSecondaryUrl')),
  textColumn('Directions', (p) => p.directionsInfo, field('directionsInfo'), {
    max: 8000,
  }),
  urlColumn('Directions Link', (p) => p.directionsUrl, field('directionsUrl')),
  textColumn('Weather', (p) => p.weatherInfo, field('weatherInfo'), {
    max: 8000,
  }),
  yesNoColumn(
    'Horseback Riding',
    (p) => p.hasHorseActivity,
    field('hasHorseActivity'),
  ),
  yesNoColumn(
    'Horse Camping',
    (p) => p.hasHorseCamping,
    field('hasHorseCamping'),
  ),
  textColumn('Nearest Town', (p) => ed(p, 'cityArea'), editorial('cityArea'), {
    max: 8000,
  }),
  textColumn('Takeaway', (p) => ed(p, 'takeaway'), editorial('takeaway'), {
    max: 8000,
  }),
  textColumn('The Riding', (p) => ed(p, 'riding'), editorial('riding'), {
    max: 8000,
  }),
  textColumn(
    'Rideable Terrain',
    (p) => ed(p, 'rideableTerrain'),
    editorial('rideableTerrain'),
    { max: 8000 },
  ),
  textColumn(
    'Trailer Parking',
    (p) => ed(p, 'trailerParking'),
    editorial('trailerParking'),
    { max: 8000 },
  ),
  textColumn('Arriving', (p) => ed(p, 'arrival'), editorial('arrival'), {
    max: 8000,
  }),
  textColumn('Where to Stay', (p) => ed(p, 'stay'), editorial('stay'), {
    max: 8000,
  }),
  textColumn(
    'Rules & Regulations',
    (p) => ed(p, 'regulations'),
    editorial('regulations'),
    { max: 8000 },
  ),
  textColumn('Planning Tips', (p) => ed(p, 'planning'), editorial('planning'), {
    max: 8000,
  }),
  yesNoColumn(
    'Horses Provided',
    (p) => ed(p, 'horsesProvided'),
    editorial('horsesProvided'),
  ),
  yesNoColumn('Publish', (p) => p.xlApproved, field('xlApproved'), [
    'Published',
  ]),
];

/** Shown for reference in the export, ignored on upload. */
const READ_ONLY = ['Source'] as const;

const sourceOf = (p: Park) =>
  p.npsId === null
    ? 'RideJoy'
    : p.manuallyManaged
      ? 'NPS (locked from sync)'
      : 'NPS (synced nightly)';

/** The editorial after a patch; null when nothing is left, which also hides the park publicly. */
function mergedEditorial(
  p: Park,
  changes: Patch['editorial'],
): Editorial | null {
  const next: Record<string, unknown> = { ...(p.xlEditorial ?? {}) };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  return Object.keys(next).length ? (next as Editorial) : null;
}

/**
 * Bulk edit parks by spreadsheet: export what the list shows, then preview
 * and apply the edited sheet. See `imports/bulk-edit.ts` for the rules.
 *
 * Same NPS rule as the single-park editor: changing a field the nightly NPS
 * sync owns locks that park against the sync, so the edit isn't overwritten.
 */
@Injectable()
export class ParkBulkEditService {
  constructor(
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    private readonly admin: AdminParksService,
    private readonly audit: AuditLogService,
  ) {}

  async export(q: Pick<AdminParksListQuery, 'q' | 'status'>) {
    if (q.status === 'archived') {
      throw new BadRequestException(
        "Archived parks can't be bulk edited. Restore them first.",
      );
    }
    const rows = await this.admin
      .filteredQuery(q)
      .orderBy('p.full_name', 'ASC')
      .addOrderBy('p.park_code', 'ASC')
      .getMany();
    const date = new Date().toISOString().slice(0, 10);
    return buildExport(
      `ridejoy-parks-${date}.xlsx`,
      [KEY, ...READ_ONLY, ...exportHeaders(COLUMNS)],
      rows.map((p) => [p.parkCode, sourceOf(p), ...exportCells(COLUMNS, p)]),
      [
        ...bulkEditRules(KEY, 'Parks'),
        ['Column', 'Notes'],
        [KEY, 'Required. Don’t change.'],
        [
          'Source',
          'For reference only: changes here are ignored. "NPS (synced nightly)" parks are refreshed from the National Park Service every night.',
        ],
        [
          'NPS parks',
          'Changing Park Name, Designation, States, Latitude/Longitude, Description, Directions, Directions Link, Weather, Horseback Riding or Horse Camping on an NPS park locks it against the nightly sync, so your edit sticks. The preview says which parks it will lock. Unlock in the park’s editor.',
        ],
        ['Park Name, States, Latitude / Longitude', 'Required.'],
        [
          'States',
          'Two-letter codes or full names, comma separated: WI or WI, MN.',
        ],
        [
          'Nearest Town … Horses Provided',
          'Editorial. A park is only public once it has editorial and Publish is Yes.',
        ],
        ['Publish', 'Yes or No.'],
        ['', ''],
        [
          'Photos, campgrounds, trails, alerts, hours, fees',
          'Not part of bulk edit: change them in each park’s editor.',
        ],
      ],
    );
  }

  async run(
    file: Express.Multer.File | undefined,
    opts: { commit: boolean },
    actor: Actor,
  ): Promise<BulkEditReport> {
    const { rows, present } = readBulkEditSheet(file, KEY, 'parks');

    const codes = [
      ...new Set(
        rows.map((r) => norm(r.get(KEY)).toLowerCase()).filter(Boolean),
      ),
    ];
    const found = codes.length
      ? await this.parks.findBy({ parkCode: In(codes) })
      : [];
    const byCode = new Map(found.map((p) => [p.parkCode, p]));

    const results: BulkEditRow[] = [];
    const patches = new Map<string, { p: Park; patch: Patch; lock: boolean }>();
    const seen = new Map<string, number>();

    for (const row of rows) {
      const key = norm(row.get(KEY)).toLowerCase();
      const sheetName = norm(row.get('Park Name', 'Name')) || '—';
      const base = {
        row: row.rowNumber,
        key,
        changes: [],
        messages: [] as string[],
      };
      const p = byCode.get(key);
      if (!key) {
        results.push({
          ...base,
          name: sheetName,
          action: 'error',
          messages: [
            'Park Code is empty. New parks are added with Import, not bulk edit.',
          ],
        });
        continue;
      }
      if (!p) {
        results.push({
          ...base,
          name: sheetName,
          action: 'error',
          messages: ['No park has this Park Code'],
        });
        continue;
      }
      if (seen.has(p.id)) {
        results.push({
          ...base,
          name: p.fullName,
          action: 'error',
          messages: [
            `Same park as row ${seen.get(p.id)}; only the first is used`,
          ],
        });
        continue;
      }
      seen.set(p.id, row.rowNumber);
      if (p.archivedAt) {
        results.push({
          ...base,
          name: p.fullName,
          action: 'error',
          messages: ['Archived; restore it before editing'],
        });
        continue;
      }

      const patch: Patch = { fields: {}, editorial: {} };
      const messages: string[] = [];
      const changes = diffRow(row, p, COLUMNS, present, patch, messages);

      const lock =
        p.npsId !== null &&
        !p.manuallyManaged &&
        Object.keys(patch.fields).some((f) =>
          (NPS_OWNED_FIELDS as readonly string[]).includes(f),
        );
      if (lock)
        messages.push('NPS park: these edits lock it against the nightly sync');

      const approved = patch.fields.xlApproved ?? p.xlApproved;
      const editorialAfter = Object.keys(patch.editorial).length
        ? mergedEditorial(p, patch.editorial)
        : p.xlEditorial;
      if (changes.length && approved && !editorialAfter) {
        messages.push(
          'Publish is Yes but it has no editorial, so it stays hidden until editorial is added',
        );
      }

      if (changes.length) patches.set(p.id, { p, patch, lock });
      results.push({
        ...base,
        name: p.fullName,
        action: changes.length
          ? 'change'
          : messages.length
            ? 'error'
            : 'unchanged',
        changes,
        messages,
      });
    }

    if (opts.commit && patches.size) {
      await this.parks.manager.transaction(async (tx) => {
        for (const { p, patch, lock } of patches.values()) {
          const write: Partial<Park> = { ...patch.fields };
          if (Object.keys(patch.editorial).length)
            write.xlEditorial = mergedEditorial(p, patch.editorial);
          if (lock)
            Object.assign(write, {
              manuallyManaged: true,
              managedAt: new Date(),
              managedBy: actor.adminUserId,
            });
          await tx.update(
            Park,
            { id: p.id },
            write as Parameters<typeof tx.update<Park>>[2],
          );
        }
      });
      for (const { p, patch, lock } of patches.values()) {
        const fields = [
          ...Object.keys(patch.fields),
          ...(Object.keys(patch.editorial).length ? ['xlEditorial'] : []),
        ];
        await this.audit.write({
          adminUserId: actor.adminUserId,
          action: 'admin.parks.update',
          targetType: 'park',
          targetId: p.parkCode,
          payload: { fields, autoLocked: lock, via: 'bulk_edit' },
          ipAddress: actor.ipAddress ?? undefined,
        });
      }
    }

    const out = bulkEditReport(opts.commit, results);
    if (opts.commit) {
      await this.audit.write({
        adminUserId: actor.adminUserId,
        action: 'admin.parks.bulk_edit',
        targetType: 'park',
        payload: {
          file: file?.originalname,
          counts: out.counts,
          fieldChanges: out.fieldChanges,
        },
        ipAddress: actor.ipAddress ?? undefined,
      });
    }
    return out;
  }
}
