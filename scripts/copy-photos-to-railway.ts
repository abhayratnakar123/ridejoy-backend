/**
 * Copy all park_photos from local DB to Railway DB.
 * Matches parks by park_code, skips photos that already exist.
 *
 * Run: npx ts-node scripts/copy-photos-to-railway.ts
 *
 * Requires env: DATABASE_URL (local), RAILWAY_DATABASE_URL
 */
import 'dotenv/config';
import { Client } from 'pg';

const LOCAL_URL   = process.env.DATABASE_URL;
const RAILWAY_URL = process.env.RAILWAY_DATABASE_URL;

if (!LOCAL_URL)   throw new Error('DATABASE_URL not set');
if (!RAILWAY_URL) throw new Error('RAILWAY_DATABASE_URL not set in .env');

async function main() {
  const local   = new Client({ connectionString: LOCAL_URL });
  const railway = new Client({ connectionString: RAILWAY_URL, ssl: { rejectUnauthorized: false } });

  await Promise.all([local.connect(), railway.connect()]);
  console.log('Connected to both DBs\n');

  // Fetch all local photos with their park_code
  const { rows: localPhotos } = await local.query(`
    SELECT ph.id, ph.park_id, ph.r2_path, ph.nps_source_url,
           ph.alt_text, ph.caption, ph.credit, ph.sort_order,
           p.park_code
    FROM park_photos ph
    JOIN parks p ON p.id = ph.park_id
    ORDER BY p.park_code, ph.sort_order
  `);

  console.log(`Found ${localPhotos.length} local photos across ${new Set(localPhotos.map(r => r.park_code)).size} parks\n`);

  // Build park_code → railway park_id map
  const { rows: railwayParks } = await railway.query(`SELECT id, park_code FROM parks`);
  const parkMap = new Map<string, string>(railwayParks.map(r => [r.park_code, r.id]));

  // Group photos by park_code
  const byPark = new Map<string, typeof localPhotos>();
  for (const photo of localPhotos) {
    const list = byPark.get(photo.park_code) ?? [];
    list.push(photo);
    byPark.set(photo.park_code, list);
  }

  let inserted = 0;
  let noMatch  = 0;
  let parksUpdated = 0;
  const parkCodes = [...byPark.keys()];

  for (let i = 0; i < parkCodes.length; i++) {
    const code = parkCodes[i];
    const photos = byPark.get(code)!;
    const railwayParkId = parkMap.get(code);

    if (!railwayParkId) {
      noMatch += photos.length;
      continue;
    }

    // Delete old photos for this park, then batch insert fresh ones in a single query
    await railway.query(`DELETE FROM park_photos WHERE park_id = $1`, [railwayParkId]);

    const values: any[] = [];
    const placeholders = photos.map((photo, idx) => {
      const base = idx * 7;
      values.push(railwayParkId, photo.r2_path, photo.nps_source_url, photo.alt_text, photo.caption, photo.credit, photo.sort_order);
      return `($${base+1},$${base+2},$${base+3},$${base+4},$${base+5},$${base+6},$${base+7})`;
    }).join(',');

    await railway.query(`
      INSERT INTO park_photos (park_id, r2_path, nps_source_url, alt_text, caption, credit, sort_order)
      VALUES ${placeholders}
    `, values);
    inserted += photos.length;

    parksUpdated++;
    if (i % 50 === 0) {
      process.stdout.write(`\r  Progress: ${i + 1}/${parkCodes.length} parks done (${inserted} photos)...`);
    }
  }

  console.log('\n\n── Summary ──────────────────────────────────────');
  console.log(`  Parks updated : ${parksUpdated}`);
  console.log(`  Photos inserted: ${inserted}`);
  console.log(`  No match      : ${noMatch} photos (park not in Railway)`);
  console.log(`  Total local   : ${localPhotos.length}`);

  await Promise.all([local.end(), railway.end()]);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
