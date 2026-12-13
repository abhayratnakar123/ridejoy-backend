import * as XLSX from 'xlsx';
import {
  type BulkColumn,
  buildExport,
  diffRow,
  exportCells,
  exportHeaders,
  locationColumn,
  phoneColumn,
  readBulkEditSheet,
  textColumn,
  urlColumn,
  yesNoColumn,
} from './bulk-edit';

interface Rec {
  id: string;
  name: string;
  phone: string | null;
  website: string | null;
  notes: string | null;
  published: boolean;
  location: { lat: number; lng: number } | null;
}
type Patch = Partial<Rec>;
const set =
  <K extends keyof Rec>(k: K) =>
  (p: Patch, v: unknown) => {
    p[k] = v as Rec[K];
  };

const COLUMNS: BulkColumn<Rec, Patch>[] = [
  textColumn('Name', (r) => r.name, set('name'), { max: 50, required: true }),
  phoneColumn('Phone', (r) => r.phone, set('phone')),
  urlColumn('Website', (r) => r.website, set('website')),
  textColumn('Notes', (r) => r.notes, set('notes'), { max: 500 }),
  yesNoColumn('Publish', (r) => r.published, set('published')),
  locationColumn((r) => r.location, set('location'), { required: false }),
];

// Values deliberately not in the shape the tidiers would produce, to prove a
// round trip doesn't "fix" them.
const REC: Rec = {
  id: 'a1',
  name: 'Example County Fairgrounds',
  phone: '608-555-0100',
  website: 'http://examplefair.org',
  notes: 'Line one\nLine two',
  published: false,
  location: { lat: 43.0743931, lng: -76.2225441 },
};

/** Export → (optionally edit the grid) → upload, as the services do. */
function roundTrip(edit?: (grid: (string | number)[][]) => void) {
  const headers = ['ID', ...exportHeaders(COLUMNS)];
  const exported = buildExport(
    't.xlsx',
    headers,
    [[REC.id, ...exportCells(COLUMNS, REC)]],
    [['x', 'y']],
  );
  const wb = XLSX.read(Buffer.from(exported.base64, 'base64'), {
    type: 'buffer',
  });
  const grid = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets.Data, {
    header: 1,
    defval: '',
  });
  edit?.(grid);
  const out = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(out, XLSX.utils.aoa_to_sheet(grid), 'Data');
  const buffer = XLSX.write(out, {
    type: 'buffer',
    bookType: 'xlsx',
  }) as Buffer;
  const file = {
    buffer,
    size: buffer.length,
    originalname: 'edited.xlsx',
  } as Express.Multer.File;

  const { rows, present } = readBulkEditSheet(file, 'ID', 'records');
  const patch: Patch = {};
  const messages: string[] = [];
  const changes = diffRow(rows[0], REC, COLUMNS, present, patch, messages);
  return { changes, patch, messages };
}

const col = (grid: (string | number)[][], header: string) =>
  grid[0].indexOf(header);

describe('bulk edit round trip', () => {
  it('changes nothing when the export is uploaded untouched', () => {
    const { changes, patch, messages } = roundTrip();
    expect(changes).toEqual([]);
    expect(patch).toEqual({});
    expect(messages).toEqual([]);
  });

  it('reports and writes an edited cell, tidied', () => {
    const { changes, patch } = roundTrip((g) => {
      g[1][col(g, 'Phone')] = '2083662964';
    });
    expect(changes).toEqual([
      { field: 'Phone', from: '608-555-0100', to: '(208) 366-2964' },
    ]);
    expect(patch).toEqual({ phone: '(208) 366-2964' });
  });

  it('clears a field when its cell is emptied', () => {
    const { changes, patch } = roundTrip((g) => {
      g[1][col(g, 'Notes')] = '';
    });
    expect(changes).toEqual([
      { field: 'Notes', from: 'Line one\nLine two', to: '' },
    ]);
    expect(patch).toEqual({ notes: null });
  });

  it('refuses to clear a required field', () => {
    const { changes, messages } = roundTrip((g) => {
      g[1][col(g, 'Name')] = '';
    });
    expect(changes).toEqual([]);
    expect(messages[0]).toMatch(/Name can't be empty/);
  });

  it('skips an unreadable value instead of clearing the field', () => {
    const { changes, patch, messages } = roundTrip((g) => {
      g[1][col(g, 'Website')] = 'not a link';
    });
    expect(changes).toEqual([]);
    expect(patch).toEqual({});
    expect(messages[0]).toMatch(/Website "not a link" isn't a link/);
  });

  it('leaves a field alone when its column is deleted', () => {
    const { changes } = roundTrip((g) => {
      const i = col(g, 'Notes');
      for (const r of g) r.splice(i, 1);
    });
    expect(changes).toEqual([]);
  });

  it('ignores a blank Yes/No cell and reads a changed one', () => {
    expect(roundTrip((g) => (g[1][col(g, 'Publish')] = '')).changes).toEqual(
      [],
    );
    const { changes, patch } = roundTrip(
      (g) => (g[1][col(g, 'Publish')] = 'yes'),
    );
    expect(changes).toEqual([{ field: 'Publish', from: 'No', to: 'Yes' }]);
    expect(patch).toEqual({ published: true });
  });

  it('moves the map pin as one change when a coordinate is edited', () => {
    const { changes, patch } = roundTrip((g) => {
      g[1][col(g, 'Latitude')] = 44.5;
    });
    expect(changes).toEqual([
      {
        field: 'Latitude / Longitude',
        from: '43.0743931, -76.2225441',
        to: '44.5, -76.222544',
      },
    ]);
    expect(patch).toEqual({ location: { lat: 44.5, lng: -76.222544 } });
  });

  it('rejects a sheet without the key column', () => {
    const out = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      out,
      XLSX.utils.aoa_to_sheet([['Name'], ['x']]),
      'Data',
    );
    const buffer = XLSX.write(out, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;
    const file = {
      buffer,
      size: buffer.length,
      originalname: 'x.xlsx',
    } as Express.Multer.File;
    expect(() => readBulkEditSheet(file, 'ID', 'records')).toThrow(
      /no "ID" column/,
    );
  });
});
