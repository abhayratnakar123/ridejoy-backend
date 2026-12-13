import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Fairground } from '../../fairgrounds/entities/fairground.entity';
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
  emailColumn,
  exportCells,
  exportHeaders,
  locationColumn,
  norm,
  phoneColumn,
  readBulkEditSheet,
  textColumn,
  urlColumn,
  yesNoColumn,
  zipColumn,
} from '../imports/bulk-edit';
import { AdminFairgroundsService } from './admin-fairgrounds.service';
import type { AdminFairgroundsListQueryDto } from './dto/fairground.dto';

interface Actor {
  adminUserId: string;
  ipAddress: string | null;
}

type Patch = Partial<Fairground>;
const set =
  <K extends keyof Fairground>(key: K) =>
  (patch: Patch, value: unknown) => {
    patch[key] = value as Fairground[K];
  };

const KEY = 'ID';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Header names match the import template, so a sheet reads the same either way. */
const COLUMNS: BulkColumn<Fairground, Patch>[] = [
  textColumn('Facility Name', (f) => f.name, set('name'), {
    max: 256,
    required: true,
    aliases: ['Fairground Name', 'Name'],
  }),
  textColumn('Address', (f) => f.streetAddress, set('streetAddress'), {
    max: 512,
    aliases: ['Street Address'],
  }),
  textColumn('City', (f) => f.city, set('city'), { max: 128 }),
  textColumn('County', (f) => f.county, set('county'), { max: 128 }),
  {
    headers: ['State'],
    current: (f) => f.state,
    parse: (raw) => {
      if (!raw) return { error: "State can't be empty; left as it was" };
      const code = toStateCode(raw);
      return US_STATE_NAMES[code]
        ? { value: code, display: code }
        : {
            error: `State "${raw.slice(0, 30)}" isn't a US state; left as it was`,
          };
    },
    apply: set('state'),
  },
  zipColumn('Zip', (f) => f.zip, set('zip'), ['ZIP Code', 'Postal Code']),
  locationColumn((f) => f.location, set('location'), { required: false }),
  emailColumn('Email', (f) => f.email, set('email'), ['E-mail']),
  phoneColumn('Phone', (f) => f.phone, set('phone'), ['Phone Number']),
  urlColumn('Web Address', (f) => f.websiteUrl, set('websiteUrl'), ['Website']),
  urlColumn('Facebook', (f) => f.facebookUrl, set('facebookUrl'), [
    'Facebook URL',
  ]),
  urlColumn('Booking Link', (f) => f.bookingUrl, set('bookingUrl'), [
    'Booking URL',
  ]),
  textColumn(
    'Booking Contact',
    (f) => f.bookingContact,
    set('bookingContact'),
    { max: 256 },
  ),
  textColumn('Office Hours', (f) => f.officeHours, set('officeHours'), {
    max: 4000,
  }),
  textColumn('Description', (f) => f.description, set('description'), {
    max: 20000,
    aliases: ['About'],
  }),
  yesNoColumn('State Fair', (f) => f.isStateFair, set('isStateFair'), [
    'State Fairgrounds',
  ]),
  yesNoColumn('Publish', (f) => f.published, set('published'), ['Published']),
];

/** Shown for reference in the export, ignored on upload. */
const READ_ONLY = ['Slug'] as const;

/**
 * Bulk edit fairgrounds by spreadsheet: export what the list shows, then
 * preview and apply the edited sheet. See `imports/bulk-edit.ts` for the rules.
 */
@Injectable()
export class FairgroundBulkEditService {
  constructor(
    @InjectRepository(Fairground)
    private readonly fairgrounds: Repository<Fairground>,
    private readonly admin: AdminFairgroundsService,
    private readonly audit: AuditLogService,
  ) {}

  async export(
    q: Pick<AdminFairgroundsListQueryDto, 'q' | 'state' | 'status'>,
  ) {
    if (q.status === 'archived') {
      throw new BadRequestException(
        "Archived fairgrounds can't be bulk edited. Restore them first.",
      );
    }
    const rows = await this.admin
      .filteredQuery(q)
      .orderBy('f.name', 'ASC')
      .addOrderBy('f.id', 'ASC')
      .getMany();
    const date = new Date().toISOString().slice(0, 10);
    return buildExport(
      `ridejoy-fairgrounds-${date}.xlsx`,
      [KEY, ...READ_ONLY, ...exportHeaders(COLUMNS)],
      rows.map((f) => [f.id, f.slug, ...exportCells(COLUMNS, f)]),
      [
        ...bulkEditRules(KEY, 'Fairgrounds'),
        ['Column', 'Notes'],
        [KEY, 'Required. Don’t change.'],
        [
          'Slug',
          'For reference only: changes here are ignored. It is part of the public page address.',
        ],
        ['Facility Name', 'Required.'],
        ['State', 'Required. Two-letter code (WI) or full name (Wisconsin).'],
        [
          'Latitude / Longitude',
          'Decimal degrees. Change both together; clear both to remove the map pin.',
        ],
        [
          'Web Address, Facebook, Booking Link',
          'Links. "example.org" becomes "https://example.org/".',
        ],
        ['Phone', '10-digit US numbers are formatted as (608) 555-0100.'],
        [
          'State Fair, Publish',
          'Yes or No. Publish shows the fairground on the public site.',
        ],
        ['', ''],
        [
          'Arenas, events, photos',
          'Not part of bulk edit: change them in each fairground’s editor.',
        ],
      ],
    );
  }

  async run(
    file: Express.Multer.File | undefined,
    opts: { commit: boolean },
    actor: Actor,
  ): Promise<BulkEditReport> {
    const { rows, present } = readBulkEditSheet(file, KEY, 'fairgrounds');

    const ids = [
      ...new Set(
        rows.map((r) => norm(r.get(KEY))).filter((id) => UUID.test(id)),
      ),
    ];
    const found = ids.length
      ? await this.fairgrounds.findBy({ id: In(ids) })
      : [];
    const byId = new Map(found.map((f) => [f.id, f]));

    const results: BulkEditRow[] = [];
    const patches = new Map<string, { f: Fairground; patch: Patch }>();
    const seen = new Map<string, number>();

    for (const row of rows) {
      const key = norm(row.get(KEY));
      const sheetName = norm(row.get('Facility Name', 'Name')) || '—';
      const base = {
        row: row.rowNumber,
        key,
        changes: [],
        messages: [] as string[],
      };
      const f = byId.get(key.toLowerCase()) ?? byId.get(key);
      if (!key) {
        results.push({
          ...base,
          name: sheetName,
          action: 'error',
          messages: [
            'ID is empty. New fairgrounds are added with Import, not bulk edit.',
          ],
        });
        continue;
      }
      if (!f) {
        results.push({
          ...base,
          name: sheetName,
          action: 'error',
          messages: ['No fairground has this ID'],
        });
        continue;
      }
      if (seen.has(f.id)) {
        results.push({
          ...base,
          name: f.name,
          action: 'error',
          messages: [
            `Same fairground as row ${seen.get(f.id)}; only the first is used`,
          ],
        });
        continue;
      }
      seen.set(f.id, row.rowNumber);
      if (f.archivedAt) {
        results.push({
          ...base,
          name: f.name,
          action: 'error',
          messages: ['Archived; restore it before editing'],
        });
        continue;
      }

      const patch: Patch = {};
      const messages: string[] = [];
      const changes = diffRow(row, f, COLUMNS, present, patch, messages);
      if (changes.length) patches.set(f.id, { f, patch });
      results.push({
        ...base,
        name: f.name,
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
      await this.fairgrounds.manager.transaction(async (tx) => {
        for (const { f, patch } of patches.values()) {
          const fields = Object.keys(patch);
          // Same rule as the editor: any edit but publishing makes the row the admin's.
          const onlyPublish = fields.length === 1 && fields[0] === 'published';
          await tx.update(Fairground, { id: f.id }, {
            ...patch,
            ...(onlyPublish ? {} : { manuallyEdited: true }),
          } as Parameters<typeof tx.update<Fairground>>[2]);
        }
      });
      for (const { f, patch } of patches.values()) {
        await this.audit.write({
          adminUserId: actor.adminUserId,
          action: 'admin.fairgrounds.update',
          targetType: 'fairground',
          targetId: f.id,
          payload: { fields: Object.keys(patch), via: 'bulk_edit' },
          ipAddress: actor.ipAddress ?? undefined,
        });
      }
    }

    const out = bulkEditReport(opts.commit, results);
    if (opts.commit) {
      await this.audit.write({
        adminUserId: actor.adminUserId,
        action: 'admin.fairgrounds.bulk_edit',
        targetType: 'fairground',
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
