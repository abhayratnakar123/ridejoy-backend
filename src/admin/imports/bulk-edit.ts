import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import {
  normalizeHeader,
  readWorkbook,
  type SheetRow,
  tidyEmail,
  tidyPhone,
  tidyUrl,
  tidyZip,
  toCoordinate,
  yesNo,
} from './spreadsheet';

/**
 * Bulk edit by spreadsheet round trip, shared by fairgrounds and parks:
 * export the current records, the admin edits cells in Excel, the upload is
 * diffed against the database and previewed, then applied.
 *
 * Rules, the same for every column:
 *  - A cell equal to what the export wrote is "unchanged", whatever tidying
 *    the column would otherwise apply, so a round trip with no edits changes
 *    nothing.
 *  - A cleared cell clears the field (refused for required fields).
 *  - A column missing from the sheet is never touched, so deleting a column
 *    is how an admin says "leave this alone".
 *  - A cell that can't be read (a bad link, an unknown state) is reported and
 *    skipped. It never clears the field.
 *  - Yes/No columns ignore blank cells: a boolean can't be "cleared".
 */

/** Exports carry long editorial text, so they get a bigger cap than imports. */
export const MAX_BULK_EDIT_BYTES = 20 * 1024 * 1024;

export interface FieldChange {
  /** The column header, as the admin knows the field. */
  field: string;
  from: string;
  to: string;
}

export type BulkEditAction = 'change' | 'unchanged' | 'error';

export interface BulkEditRow {
  /** Row number as the admin sees it in Excel (the header is row 1). */
  row: number;
  /** The record key from the sheet: a fairground ID or a park code. */
  key: string;
  name: string;
  action: BulkEditAction;
  changes: FieldChange[];
  /** Cells that couldn't be used, and notes like "this park will be locked". */
  messages: string[];
}

export interface BulkEditReport {
  committed: boolean;
  total: number;
  counts: Record<BulkEditAction, number>;
  /** Fields changed across every row, i.e. what Apply writes. */
  fieldChanges: number;
  rows: BulkEditRow[];
}

export function bulkEditReport(
  committed: boolean,
  rows: BulkEditRow[],
): BulkEditReport {
  const counts: Record<BulkEditAction, number> = {
    change: 0,
    unchanged: 0,
    error: 0,
  };
  let fieldChanges = 0;
  for (const r of rows) {
    counts[r.action]++;
    fieldChanges += r.changes.length;
  }
  return { committed, total: rows.length, counts, fieldChanges, rows };
}

/** Reading one cell: write this value, leave the field alone, or report a problem. */
export type CellResult =
  | { value: unknown; display: string }
  | { skip: true }
  | { error: string };

/**
 * One editable column, or a pair of export columns edited as one field
 * (Latitude + Longitude). `E` is the entity; `P` is the patch the service writes.
 */
export interface BulkColumn<E, P> {
  /** Export headers, usually one. */
  headers: string[];
  /** Other spellings accepted on upload, per header. */
  aliases?: string[][];
  /** The current value, as compared on upload and shown in the preview. */
  current(e: E): string;
  /** Export cells for the current value, one per header. Defaults to [current]. */
  cells?(e: E): (string | number)[];
  /** The uploaded value in the same form as `current`. Defaults to the one cell. */
  read?(row: SheetRow): string;
  parse(raw: string): CellResult;
  apply(patch: P, value: unknown): void;
}

/** Line endings and outer whitespace aren't edits. */
export function norm(v: string | null | undefined): string {
  return (v ?? '').replace(/\r\n?/g, '\n').trim();
}

/** Headers of the uploaded sheet, normalized, for "is this column present". */
export function headerSet(headers: string[]): Set<string> {
  return new Set(headers.map(normalizeHeader));
}

/** A column takes part only when the sheet has every one of its headers. */
export function hasColumn<E, P>(
  present: Set<string>,
  col: BulkColumn<E, P>,
): boolean {
  return col.headers.every((h, i) =>
    [h, ...(col.aliases?.[i] ?? [])].some((n) =>
      present.has(normalizeHeader(n)),
    ),
  );
}

function readCell<E, P>(row: SheetRow, col: BulkColumn<E, P>): string {
  return col.read
    ? col.read(row)
    : norm(row.get(col.headers[0], ...(col.aliases?.[0] ?? [])));
}

/** Export headers for a column list, in order. */
export function exportHeaders<E, P>(columns: BulkColumn<E, P>[]): string[] {
  return columns.flatMap((c) => c.headers);
}

/** One export row for a record. */
export function exportCells<E, P>(
  columns: BulkColumn<E, P>[],
  e: E,
): (string | number)[] {
  return columns.flatMap((c) => (c.cells ? c.cells(e) : [c.current(e)]));
}

/**
 * Diffs one sheet row against its record over the columns the sheet has.
 * Returns the changes, and fills `patch` with what to write.
 */
export function diffRow<E, P>(
  row: SheetRow,
  e: E,
  columns: BulkColumn<E, P>[],
  present: Set<string>,
  patch: P,
  messages: string[],
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const col of columns) {
    if (!hasColumn(present, col)) continue;
    const raw = readCell(row, col);
    const before = col.current(e);
    if (raw === before) continue;
    const r = col.parse(raw);
    if ('error' in r) {
      messages.push(r.error);
      continue;
    }
    if ('skip' in r || r.display === before) continue;
    col.apply(patch, r.value);
    changes.push({
      field: col.headers.join(' / '),
      from: before,
      to: r.display,
    });
  }
  return changes;
}

/** Reads an upload for bulk edit, insisting on the key column. */
export function readBulkEditSheet(
  file: Express.Multer.File | undefined,
  keyHeader: string,
  noun: string,
) {
  const { first } = readWorkbook(file, MAX_BULK_EDIT_BYTES);
  const present = headerSet(first.headers);
  if (!present.has(normalizeHeader(keyHeader))) {
    throw new BadRequestException(
      `The sheet has no "${keyHeader}" column, so its rows can't be matched to ${noun}. ` +
        'Start from "Download current data" and keep that column as it is.',
    );
  }
  return { rows: first.rows, present };
}

/** The export: a Data tab of current values plus an Instructions tab, base64. */
export function buildExport(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
  instructions: string[][],
): { filename: string; base64: string } {
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  sheet['!cols'] = headers.map((h) => ({
    wch: Math.max(14, Math.min(40, h.length + 4)),
  }));
  XLSX.utils.book_append_sheet(wb, sheet, 'Data');
  const help = XLSX.utils.aoa_to_sheet(instructions);
  help['!cols'] = [{ wch: 28 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(wb, help, 'Instructions');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return { filename, base64: buf.toString('base64') };
}

/** Instructions-tab rows every bulk-edit export shares. */
export function bulkEditRules(keyHeader: string, noun: string): string[][] {
  return [
    [
      'How bulk edit works',
      `Change cells on the Data tab, save, and upload the file in Admin → ${noun} → Bulk edit. You see every change before anything is saved.`,
    ],
    [
      keyHeader,
      `Don't change this column: it's how each row finds its record. Rows can't be added here; use Import for new ${noun.toLowerCase()}.`,
    ],
    [
      'Clearing a cell',
      'Clears that field. Required fields (marked in the column list) can’t be cleared.',
    ],
    [
      'Deleting a column',
      'Leaves that field as it is for every row. Delete the columns you don’t want to touch.',
    ],
    [
      'Deleting a row',
      'Leaves that record as it is. Nothing is ever deleted by bulk edit.',
    ],
    ['Yes / No columns', 'Yes or No. A blank cell leaves the value as it is.'],
    ['', ''],
  ];
}

// ---------------------------------------------------------------------------
// Column builders
// ---------------------------------------------------------------------------

type Getter<E> = (e: E) => string | null | undefined;
type Setter<P> = (patch: P, value: unknown) => void;

/** Free text. Blank clears unless `required`. */
export function textColumn<E, P>(
  header: string,
  get: Getter<E>,
  set: Setter<P>,
  opts: { max: number; required?: boolean; aliases?: string[] },
): BulkColumn<E, P> {
  return {
    headers: [header],
    aliases: [opts.aliases ?? []],
    current: (e) => norm(get(e)),
    parse: (raw) => {
      if (!raw)
        return opts.required
          ? { error: `${header} can't be empty; left as it was` }
          : { value: null, display: '' };
      if (raw.length > opts.max)
        return {
          error: `${header} is over ${opts.max} characters; left as it was`,
        };
      return { value: raw, display: raw };
    },
    apply: set,
  };
}

/** A cell that's tidied on the way in (links, phones, ZIPs, emails); null from `tidy` means unreadable. */
function tidiedColumn<E, P>(
  header: string,
  get: Getter<E>,
  set: Setter<P>,
  tidy: (raw: string) => string | null,
  what: string,
  aliases: string[] = [],
): BulkColumn<E, P> {
  return {
    headers: [header],
    aliases: [aliases],
    current: (e) => norm(get(e)),
    parse: (raw) => {
      if (!raw) return { value: null, display: '' };
      const v = tidy(raw);
      return v === null
        ? {
            error: `${header} "${raw.slice(0, 40)}" isn't ${what}; left as it was`,
          }
        : { value: v, display: v };
    },
    apply: set,
  };
}

export const urlColumn = <E, P>(
  header: string,
  get: Getter<E>,
  set: Setter<P>,
  aliases?: string[],
) => tidiedColumn(header, get, set, tidyUrl, 'a link', aliases);
export const phoneColumn = <E, P>(
  header: string,
  get: Getter<E>,
  set: Setter<P>,
  aliases?: string[],
) => tidiedColumn(header, get, set, tidyPhone, 'a phone number', aliases);
export const zipColumn = <E, P>(
  header: string,
  get: Getter<E>,
  set: Setter<P>,
  aliases?: string[],
) => tidiedColumn(header, get, set, tidyZip, 'a ZIP code', aliases);
export const emailColumn = <E, P>(
  header: string,
  get: Getter<E>,
  set: Setter<P>,
  aliases?: string[],
) => tidiedColumn(header, get, set, tidyEmail, 'an email address', aliases);

/** Yes / No. Blank leaves it alone. */
export function yesNoColumn<E, P>(
  header: string,
  get: (e: E) => boolean | null | undefined,
  set: Setter<P>,
  aliases: string[] = [],
): BulkColumn<E, P> {
  const show = (b: boolean) => (b ? 'Yes' : 'No');
  return {
    headers: [header],
    aliases: [aliases],
    current: (e) => show(Boolean(get(e))),
    parse: (raw) => {
      if (!raw) return { skip: true };
      const b = yesNo(raw);
      return b === null
        ? {
            error: `${header} "${raw.slice(0, 20)}" isn't Yes or No; left as it was`,
          }
        : { value: b, display: show(b) };
    },
    apply: set,
  };
}

/**
 * Latitude + Longitude as one field: two export cells, compared and written
 * together as "lat, lng", so moving a pin is one change in the preview.
 */
export function locationColumn<E, P>(
  get: (e: E) => { lat: number; lng: number } | null | undefined,
  set: Setter<P>,
  opts: { required: boolean },
): BulkColumn<E, P> {
  const show = (lat: number | string, lng: number | string) => `${lat}, ${lng}`;
  return {
    headers: ['Latitude', 'Longitude'],
    aliases: [['Lat'], ['Lng', 'Lon']],
    current: (e) => {
      const loc = get(e);
      return loc ? show(loc.lat, loc.lng) : '';
    },
    cells: (e) => {
      const loc = get(e);
      return loc ? [loc.lat, loc.lng] : ['', ''];
    },
    read: (row) => {
      const lat = norm(row.get('Latitude', 'Lat'));
      const lng = norm(row.get('Longitude', 'Lng', 'Lon'));
      return lat || lng ? show(lat, lng) : '';
    },
    parse: (raw) => {
      if (!raw) {
        return opts.required
          ? {
              error: "Latitude and Longitude can't be empty; left as they were",
            }
          : { value: null, display: '' };
      }
      const [rawLat = '', rawLng = ''] = raw.split(',').map((s) => s.trim());
      const lat = toCoordinate(rawLat, -90, 90);
      const lng = toCoordinate(rawLng, -180, 180);
      if (lat === null || lng === null) {
        return {
          error: `Latitude/Longitude "${raw.slice(0, 40)}" isn't a valid map position; left as it was`,
        };
      }
      return { value: { lat, lng }, display: show(lat, lng) };
    },
    apply: set,
  };
}
