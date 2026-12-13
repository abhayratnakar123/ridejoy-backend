import 'dotenv/config';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { DataSource } from 'typeorm';
import dataSource from '../ormconfig';
import { Park } from '../src/parks/entities/park.entity';

// ─── NPS park-code mapping for the 71 Federal parks in the Excel ─────────────
const FED_TO_NPS: Record<string, string> = {
  'FED-001': 'asis',  // Assateague Island National Seashore
  'FED-002': 'badl',  // Badlands National Park
  'FED-003': 'biso',  // Big South Fork National River & Recreation Area
  'FED-004': 'care',  // Capitol Reef National Park
  'FED-005': 'cave',  // Carlsbad Caverns National Park
  'FED-006': 'glac',  // Glacier National Park
  'FED-007': 'grca',  // Grand Canyon National Park
  'FED-008': 'grte',  // Grand Teton National Park
  'FED-009': 'grba',  // Great Basin National Park
  'FED-010': 'grsa',  // Great Sand Dunes National Park & Preserve
  'FED-011': 'grsm',  // Great Smoky Mountains National Park
  'FED-012': 'gumo',  // Guadalupe Mountains National Park
  'FED-013': 'jotr',  // Joshua Tree National Park
  'FED-014': 'lake',  // Lake Mead National Recreation Area
  'FED-015': 'lavo',  // Lassen Volcanic National Park
  'FED-016': 'maca',  // Mammoth Cave National Park
  'FED-017': 'noca',  // North Cascades National Park
  'FED-018': 'olym',  // Olympic National Park
  'FED-019': 'orpi',  // Organ Pipe Cactus National Monument
  'FED-020': 'ozar',  // Ozark National Scenic Riverways
  'FED-021': 'pefo',  // Petrified Forest National Park
  'FED-022': 'pohe',  // Potomac Heritage National Scenic Trail
  'FED-023': 'redw',  // Redwood National and State Parks
  'FED-024': 'seki',  // Sequoia & Kings Canyon National Parks
  'FED-025': 'thro',  // Theodore Roosevelt National Park
  'FED-026': 'whis',  // Whiskeytown National Recreation Area
  'FED-027': 'acad',  // Acadia National Park
  'FED-028': 'arch',  // Arches National Park
  'FED-029': 'blca',  // Black Canyon Of The Gunnison National Park
  'FED-030': 'cali',  // California National Historic Trail
  'FED-031': 'cana',  // Canaveral National Seashore
  'FED-032': 'cany',  // Canyonlands National Park
  'FED-033': 'cato',  // Catoctin Mountain Park
  'FED-034': 'choh',  // Chesapeake & Ohio Canal National Historical Park
  'FED-035': 'chch',  // Chickamauga & Chattanooga National Military Park
  'FED-036': 'chic',  // Chickasaw National Recreation Area
  'FED-037': 'cure',  // Curecanti National Recreation Area
  'FED-038': 'cuva',  // Cuyahoga Valley National Park
  'FED-039': 'dewa',  // Delaware Water Gap National Recreation Area
  'FED-040': 'ebla',  // Ebey's Landing National Historical Reserve
  'FED-041': 'frst',  // First State National Monument
  'FED-042': 'gett',  // Gettysburg National Military Park
  'FED-043': 'goga',  // Golden Gate National Recreation Area
  'FED-044': 'guis',  // Gulf Islands National Seashore
  'FED-045': 'juba',  // Juan Bautista de Anza National Historic Trail
  'FED-046': 'kemo',  // Kennesaw Mountain National Battlefield Park
  'FED-047': 'lamr',  // Lake Meredith National Recreation Area
  'FED-048': 'liri',  // Little River Canyon National Preserve
  'FED-049': 'mana',  // Manassas National Battlefield Park
  'FED-050': 'mabi',  // Marsh-Billings-Rockefeller National Historical Park
  'FED-051': 'mopi',  // Mormon Pioneer National Historic Trail
  'FED-052': 'morr',  // Morristown National Historical Park
  'FED-053': 'natt',  // Natchez Trace National Scenic Trail
  'FED-054': 'neri',  // New River Gorge National Park and Reserve
  'FED-055': 'noco',  // North Country National Scenic Trail
  'FED-056': 'oreg',  // Oregon National Historic Trail
  'FED-057': 'peri',  // Pea Ridge National Military Park
  'FED-058': 'poex',  // Pony Express National Historic Trail
  'FED-059': 'rocr',  // Rock Creek Park
  'FED-060': 'romo',  // Rocky Mountain National Park
  'FED-061': 'samo',  // Santa Monica Mountains National Recreation Area
  'FED-062': 'sara',  // Saratoga National Historical Park
  'FED-063': 'shen',  // Shenandoah National Park
  'FED-064': 'tusp',  // Tule Springs Fossil Beds National Monument
  'FED-065': 'vall',  // Valles Caldera National Preserve
  'FED-066': 'wicr',  // Wilson's Creek National Battlefield
  'FED-067': 'wica',  // Wind Cave National Park
  'FED-068': 'yell',  // Yellowstone National Park
  'FED-069': 'yose',  // Yosemite National Park
  'FED-070': 'brca',  // Bryce Canyon National Park
  'FED-071': 'sagu',  // Saguaro National Park
};

const STATE_CODE: Record<string, string> = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR',
  California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE',
  Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID',
  Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS',
  Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD',
  Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS',
  Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV',
  'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY',
  'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK',
  Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC',
  'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT',
  Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV',
  Wisconsin: 'WI', Wyoming: 'WY', 'District of Columbia': 'DC',
};

// State-level sheet names (all sheets except meta/utility sheets)
const META_SHEETS = new Set([
  'Cover_Image', 'Master List', 'Cover Welcome', 'Executive Summary',
  'Source URL Library', 'Audit Summary', 'Audit Conflicts', 'Audit Missing Parks',
  'Address Audit Summary', 'Address Audit', 'Address Resolutions - 34',
  'Skip Notes - HI ID IN', 'README', 'Brand Guide', 'Content Schema',
  'State Index', 'Federal Parks', 'Skip Notes - LA ME MD',
  'Skip Notes - MA to MT', 'Skip Notes - NE to TX',
  'Terrain Cleanup Log', 'Rideable Terrain Fill Log', 'Rideable Terrain Unresolved',
]);

interface ParkRow {
  destinationId: string;
  fullName: string;
  state: string;       // full state name
  cityArea: string;
  streetAddress: string;
  lat: number | null;
  lng: number | null;
  rideableTerrain: string;
  trailerParking: string;
  horseCampingAllowed: boolean;
  horsesProvided: boolean;
  takeaway: string;
  overview: string;
  arrival: string;
  riding: string;
  stay: string;
  regulations: string;
  planning: string;
}

function str(v: unknown): string {
  return v != null && String(v).trim() ? String(v).trim() : '';
}

function parseYN(v: unknown): boolean {
  return String(v ?? '').trim().toUpperCase().startsWith('Y');
}

function parseNum(v: unknown): number | null {
  const n = parseFloat(String(v ?? ''));
  return isNaN(n) ? null : n;
}

function parseSheet(wb: XLSX.WorkBook, sheetName: string): ParkRow[] {
  const sheet = wb.Sheets[sheetName];
  if (!sheet) return [];
  const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });

  // Find the header row (contains "Destination ID")
  let headerIdx = -1;
  for (let i = 0; i < data.length; i++) {
    const row = data[i] as unknown[];
    if (Array.isArray(row) && row[0] === 'Destination ID') { headerIdx = i; break; }
  }
  if (headerIdx === -1) return [];

  return (data.slice(headerIdx + 1) as unknown[][])
    .filter((row) => Array.isArray(row) && row[0] && String(row[0]).match(/^[A-Z]{2,3}-/))
    .map((row) => ({
      destinationId: str(row[0]),
      fullName:       str(row[1]),
      state:          str(row[2]),
      cityArea:       str(row[3]),
      streetAddress:  str(row[4]),
      lat:            parseNum(row[5]),
      lng:            parseNum(row[6]),
      rideableTerrain: str(row[7]),
      trailerParking: str(row[8]),
      horseCampingAllowed: parseYN(row[9]),
      horsesProvided: parseYN(row[10]),
      takeaway:       str(row[11]),
      overview:       str(row[12]),
      arrival:        str(row[13]),
      riding:         str(row[14]),
      stay:           str(row[15]),
      regulations:    str(row[16]),
      planning:       str(row[17]),
    }));
}

interface UrlRow {
  destinationId: string;
  primaryUrl: string;
  secondaryUrl: string;
}

function parseUrlSheet(wb: XLSX.WorkBook): Map<string, UrlRow> {
  const sheet = wb.Sheets['Source URL Library'];
  if (!sheet) return new Map();
  const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });

  let headerIdx = -1;
  for (let i = 0; i < data.length; i++) {
    const row = data[i] as unknown[];
    if (Array.isArray(row) && row[0] === 'Destination ID') { headerIdx = i; break; }
  }
  if (headerIdx === -1) return new Map();

  const map = new Map<string, UrlRow>();
  (data.slice(headerIdx + 1) as unknown[][])
    .filter((row) => Array.isArray(row) && row[0])
    .forEach((row) => {
      const id = str(row[0]);
      const primary = str(row[4]);
      const secondary = str(row[5]);
      map.set(id, {
        destinationId: id,
        primaryUrl: primary.startsWith('http') ? primary : '',
        secondaryUrl: secondary.startsWith('http') ? secondary : '',
      });
    });
  return map;
}

async function seed(ds: DataSource) {
  const repo = ds.getRepository(Park);
  const xlPath = path.join(process.cwd(), 'parks-xl', 'url.xlsx');
  const wb = XLSX.readFile(xlPath);

  // Build URL lookup map
  const urlMap = parseUrlSheet(wb);

  // Collect all park rows from Federal Parks sheet + all state sheets
  const allRows: ParkRow[] = [];
  const fedRows = parseSheet(wb, 'Federal Parks');
  allRows.push(...fedRows);
  for (const sheetName of wb.SheetNames) {
    if (!META_SHEETS.has(sheetName)) {
      allRows.push(...parseSheet(wb, sheetName));
    }
  }

  console.log(`\nLoaded ${allRows.length} parks from Excel`);
  console.log(`  Federal: ${fedRows.length}`);
  console.log(`  State:   ${allRows.length - fedRows.length}\n`);

  let created = 0, updated = 0, skipped = 0;

  for (const row of allRows) {
    const urls = urlMap.get(row.destinationId);
    const editorial = {
      takeaway:        row.takeaway       || undefined,
      arrival:         row.arrival        || undefined,
      riding:          row.riding         || undefined,
      stay:            row.stay           || undefined,
      regulations:     row.regulations    || undefined,
      planning:        row.planning       || undefined,
      rideableTerrain: row.rideableTerrain || undefined,
      trailerParking:  row.trailerParking  || undefined,
      horsesProvided:  row.horsesProvided || undefined,
      cityArea:        row.cityArea        || undefined,
    };

    const isFederal = row.destinationId.startsWith('FED-');

    if (isFederal) {
      // ── Federal park: find existing NPS park by parkCode and stamp xl fields ──
      const npsCode = FED_TO_NPS[row.destinationId];
      if (!npsCode) {
        console.warn(`  SKIP ${row.destinationId} — no NPS parkCode mapping`);
        skipped++;
        continue;
      }
      const existing = await repo.findOne({ where: { parkCode: npsCode } });
      if (!existing) {
        // Not yet synced from NPS — create a stub with Excel data so the park is
        // visible immediately. upsertNpsPark will enrich it when sync runs later.
        const stateCode = STATE_CODE[row.state] ?? row.state;
        const location = row.lat !== null && row.lng !== null
          ? { lat: row.lat, lng: row.lng }
          : null;
        const entity = repo.create({
          parkCode:       npsCode,
          fullName:       row.fullName,
          name:           row.fullName,
          description:    row.overview || null,
          states:         [stateCode],
          location,
          hasHorseActivity: true,
          hasHorseCamping:  row.horseCampingAllowed,
          isActive:         true,
          xlDestinationId:  row.destinationId,
          xlApproved:       true,
          streetAddress:    row.streetAddress  || null,
          xlPrimaryUrl:     urls?.primaryUrl   || null,
          xlSecondaryUrl:   urls?.secondaryUrl || null,
          xlEditorial:      editorial,
        });
        await repo.save(entity);
        console.log(`  + FED created (stub) ${row.destinationId} → ${npsCode}  (${row.fullName})`);
        created++;
        continue;
      }
      await repo.update({ id: existing.id }, {
        xlDestinationId: row.destinationId,
        xlApproved: true,
        xlPrimaryUrl:   urls?.primaryUrl   || null,
        xlSecondaryUrl: urls?.secondaryUrl || null,
        xlEditorial:    editorial,
        ...(existing.hasHorseCamping ? {} : { hasHorseCamping: row.horseCampingAllowed }),
      } as Parameters<typeof repo.update>[1]);
      console.log(`  ✓ FED updated  ${row.destinationId} → ${npsCode}  (${row.fullName})`);
      updated++;

    } else {
      // ── State park: upsert by xl_destination_id ──────────────────────────────
      const parkCode = row.destinationId.toLowerCase();   // e.g. al-omsp-001
      const stateCode = STATE_CODE[row.state];
      if (!stateCode) {
        console.warn(`  SKIP ${row.destinationId} — unknown state "${row.state}"`);
        skipped++;
        continue;
      }

      const location = row.lat !== null && row.lng !== null
        ? { lat: row.lat, lng: row.lng }
        : null;

      const existing = await repo.findOne({ where: { xlDestinationId: row.destinationId } });

      const payload: Partial<Park> = {
        parkCode,
        fullName:           row.fullName,
        name:               row.fullName,
        description:        row.overview  || null,
        states:             [stateCode],
        location,
        hasHorseActivity:   true,
        hasHorseCamping:    row.horseCampingAllowed,
        isActive:           true,
        xlDestinationId:    row.destinationId,
        xlApproved:         true,
        streetAddress:      row.streetAddress  || null,
        xlPrimaryUrl:       urls?.primaryUrl   || null,
        xlSecondaryUrl:     urls?.secondaryUrl || null,
        xlEditorial:        editorial,
      };

      if (existing) {
        await repo.update({ id: existing.id }, payload as Parameters<typeof repo.update>[1]);
        console.log(`  ✓ STATE updated  ${row.destinationId}  (${row.fullName})`);
        updated++;
      } else {
        const entity = repo.create(payload);
        await repo.save(entity);
        console.log(`  + STATE created  ${row.destinationId}  (${row.fullName})`);
        created++;
      }
    }
  }

  console.log(`\n── Summary ─────────────────────────────────────`);
  console.log(`  Created : ${created}`);
  console.log(`  Updated : ${updated}`);
  console.log(`  Skipped : ${skipped}`);
  console.log(`  Total   : ${allRows.length}\n`);
}

(async () => {
  const ds = await dataSource.initialize();
  try {
    await seed(ds);
  } finally {
    await ds.destroy();
  }
})().then(
  () => process.exit(0),
  (err) => { console.error(err); process.exit(1); },
);
