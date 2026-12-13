import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';

/**
 * Shared plumbing for the admin's spreadsheet imports (fairgrounds, parks):
 * read the first tab, look columns up by a forgiving header match, and tidy
 * the values people type into spreadsheets.
 */

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;

export interface SheetRow {
  /** 1-based row number as the admin sees it in Excel (header is row 1). */
  rowNumber: number;
  get(...headers: string[]): string;
}

/** "Park Name *" and "park_name" both become "parkname". */
export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cellString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

export interface SheetTab {
  name: string;
  headers: string[];
  rows: SheetRow[];
}

export interface Workbook {
  /** The first tab: where each template keeps its main rows. */
  first: SheetTab;
  /** A tab by name (case and spacing ignored), or null if the file has none. */
  tab(name: string): SheetTab | null;
}

/** Reads every tab of an uploaded .xlsx/.xls/.csv. */
export function readWorkbook(file: Express.Multer.File | undefined, maxBytes = MAX_IMPORT_BYTES): Workbook {
  if (!file) throw new BadRequestException('Attach a spreadsheet file');
  if (file.size > maxBytes) {
    throw new BadRequestException(`The file is over ${Math.round(maxBytes / (1024 * 1024))} MB`);
  }
  if (!/\.(xlsx|xls|csv)$/i.test(file.originalname ?? '')) {
    throw new BadRequestException('Upload an Excel (.xlsx, .xls) or CSV file');
  }
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(file.buffer, { type: 'buffer' });
  } catch {
    throw new BadRequestException("That file couldn't be read as a spreadsheet");
  }
  const firstName = wb.SheetNames[0];
  if (!firstName) throw new BadRequestException('The spreadsheet has no sheets');
  const first = parseTab(firstName, wb.Sheets[firstName]!);
  if (!first) throw new BadRequestException('The first row must hold the column names');
  return {
    first,
    tab: (name: string) => {
      const match = wb.SheetNames.find((n) => normalizeHeader(n) === normalizeHeader(name));
      return match ? parseTab(match, wb.Sheets[match]!) : null;
    },
  };
}

/** The first tab only — for templates that keep everything on one tab. */
export function readSheet(file: Express.Multer.File | undefined): { headers: string[]; rows: SheetRow[] } {
  const { first } = readWorkbook(file);
  return { headers: first.headers, rows: first.rows };
}

function parseTab(name: string, sheet: XLSX.WorkSheet): SheetTab | null {
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: true });
  const headers = (grid[0] ?? []).map((h) => cellString(h));
  if (headers.every((h) => !h)) return null;
  const index = new Map(headers.map((h, i) => [normalizeHeader(h), i] as const));

  const rows: SheetRow[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r] ?? [];
    if (cells.every((c) => cellString(c) === '')) continue;
    rows.push({
      rowNumber: r + 1,
      get: (...names: string[]) => {
        for (const n of names) {
          const i = index.get(normalizeHeader(n));
          if (i !== undefined) {
            const v = cellString(cells[i]);
            if (v) return v;
          }
        }
        return '';
      },
    });
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new BadRequestException(`At most ${MAX_IMPORT_ROWS} rows per tab; "${name}" has ${rows.length}`);
  }
  return { name, headers, rows };
}

/**
 * A calendar date as "YYYY-MM-DD", from what Excel gives us: a date cell
 * (a serial number like 46217), "2026-07-14", or US-style "7/14/2026".
 */
export function toIsoDate(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };
  if (/^\d{4,5}(\.\d+)?$/.test(v)) {
    const p = XLSX.SSF.parse_date_code(Number(v));
    return p && valid(p.y, p.m, p.d) ? `${p.y}-${pad(p.m)}-${pad(p.d)}` : null;
  }
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) {
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const [mo, d] = [Number(m[1]), Number(m[2])];
    return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  return null;
}

/** The columns a template requires that this file doesn't have. */
export function missingColumns(headers: string[], required: string[][]): string[] {
  const present = new Set(headers.map(normalizeHeader));
  return required.filter((alts) => !alts.some((a) => present.has(normalizeHeader(a)))).map((alts) => alts[0]!);
}

/** "2083662964" → "(208) 366-2964"; anything else is kept as typed. */
export function tidyPhone(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const digits = v.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length === 10) return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
  return v.slice(0, 64);
}

/** Excel drops leading zeros: 2134 was ZIP 02134. */
export function tidyZip(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^\d{3,4}$/.test(v)) return v.padStart(5, '0');
  return /^\d{5}(-\d{4})?$/.test(v) ? v : null;
}

/** "jaspercofair.com" → "https://jaspercofair.com"; junk → null. */
export function tidyUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(candidate);
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function tidyEmail(raw: string): string | null {
  const v = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v.toLowerCase() : null;
}

/** "Yes", "y", "true", "1", "x" → true; blank → null (leave as is). */
export function yesNo(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (['yes', 'y', 'true', '1', 'x'].includes(v)) return true;
  if (['no', 'n', 'false', '0'].includes(v)) return false;
  return null;
}

export function toCoordinate(raw: string, min: number, max: number): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 1e6) / 1e6 : null;
}

export type ImportAction = 'create' | 'update' | 'skip' | 'error';

export interface ImportRowResult {
  /** Which tab the row is on, for workbooks with more than one. */
  sheet?: string;
  row: number;
  name: string;
  action: ImportAction;
  /** Why it was skipped or failed, or what was cleaned up on the way in. */
  messages: string[];
  /** The created/updated record, once committed. */
  id?: string;
}

export interface ImportReport {
  committed: boolean;
  total: number;
  counts: Record<ImportAction, number>;
  rows: ImportRowResult[];
}

export function report(committed: boolean, rows: ImportRowResult[]): ImportReport {
  const counts: Record<ImportAction, number> = { create: 0, update: 0, skip: 0, error: 0 };
  for (const r of rows) counts[r.action]++;
  return { committed, total: rows.length, counts, rows };
}

export interface TemplateTab {
  name: string;
  headers: string[];
  examples: (string | number)[][];
}

/** A .xlsx with a Data tab, any extra tabs, and an Instructions tab, as base64. */
export function buildTemplate(
  filename: string,
  headers: string[],
  examples: (string | number)[][],
  instructions: string[][],
  extraTabs: TemplateTab[] = [],
): { filename: string; base64: string } {
  const wb = XLSX.utils.book_new();
  for (const t of [{ name: 'Data', headers, examples }, ...extraTabs]) {
    const sheet = XLSX.utils.aoa_to_sheet([t.headers, ...t.examples]);
    sheet['!cols'] = t.headers.map((h) => ({ wch: Math.max(14, Math.min(40, h.length + 4)) }));
    XLSX.utils.book_append_sheet(wb, sheet, t.name);
  }
  const help = XLSX.utils.aoa_to_sheet(instructions);
  help['!cols'] = [{ wch: 28 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, help, 'Instructions');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return { filename, base64: buf.toString('base64') };
}
