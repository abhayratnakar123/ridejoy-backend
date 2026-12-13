/**
 * One-shot script: fetch the 19 federal parks that were skipped by seed:xl-parks
 * because they were not yet in the DB, then re-stamp them via seed logic.
 * Run with: ts-node scripts/sync-missing-fed-parks.ts
 */
import 'dotenv/config';
import dataSource from '../ormconfig';
import { Park } from '../src/parks/entities/park.entity';
import { ParkPhoto } from '../src/parks/entities/park-photo.entity';
import { NpsClient } from '../src/sync/nps/nps.client';
import { upsertNpsPark } from '../src/sync/jobs/sync-nps-parks.processor';

const MISSING_PARK_CODES = [
  'pefo', 'pohe', 'redw', 'seki', 'thro', 'whis',
  'poex', 'rocr', 'romo', 'samo', 'sara', 'shen',
  'tusp', 'vall', 'wicr', 'wica', 'yell', 'yose', 'sagu',
];

const NPS_FIELDS = [
  'images', 'activities', 'topics', 'contacts',
  'entranceFees', 'entrancePasses', 'operatingHours',
  'addresses', 'directionsInfo', 'directionsUrl', 'weatherInfo',
];

async function main() {
  const ds = await dataSource.initialize();
  const parkRepo = ds.getRepository(Park);
  const photoRepo = ds.getRepository(ParkPhoto);

  const client = new NpsClient(
    process.env.NPS_API_BASE_URL ?? 'https://developer.nps.gov/api/v1',
    process.env.NPS_API_KEY!,
  );

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  type NpsListResult = Awaited<ReturnType<typeof client.listParks>>;
  const fetchWithRetry = async (codes: string[], attempt = 1): Promise<NpsListResult> => {
    try {
      return await client.listParks({ parkCode: codes, limit: 50, fields: NPS_FIELDS });
    } catch (err: any) {
      if (attempt <= 4 && String(err?.message ?? '').includes('429')) {
        const wait = attempt * 20_000;
        console.log(`  Rate limited — waiting ${wait / 1000}s then retrying (attempt ${attempt}/4)…`);
        await sleep(wait);
        return fetchWithRetry(codes, attempt + 1);
      }
      throw err;
    }
  };

  // Fetch in two batches of ~10 to reduce per-request payload
  const batch1 = MISSING_PARK_CODES.slice(0, 10);
  const batch2 = MISSING_PARK_CODES.slice(10);

  console.log(`Fetching batch 1 (${batch1.length} parks)…`);
  const res1 = await fetchWithRetry(batch1);
  console.log(`  Got ${res1.data.length}. Waiting 5s before batch 2…`);
  await sleep(5000);

  console.log(`Fetching batch 2 (${batch2.length} parks)…`);
  const res2 = await fetchWithRetry(batch2);
  console.log(`  Got ${res2.data.length}\n`);

  const res = { data: [...res1.data, ...res2.data] };
  console.log(`NPS returned ${res.data.length} parks total\n`);

  let upserted = 0;
  for (const item of res.data) {
    const park = await upsertNpsPark(parkRepo, item);

    // Upsert hero photos
    for (const img of (item as any).images ?? []) {
      if (!img.url) continue;
      const existing = await photoRepo.findOne({
        where: { parkId: park.id, npsSourceUrl: img.url },
      });
      if (!existing) {
        await photoRepo.save(
          photoRepo.create({
            parkId: park.id,
            npsSourceUrl: img.url,
            altText: img.altText ?? null,
            caption: img.caption ?? null,
            credit: img.credit ?? null,
            sortOrder: 0,
          }),
        );
      }
    }

    console.log(`  ✓ upserted ${item.parkCode}  (${item.fullName})`);
    upserted++;
  }

  const notFound = MISSING_PARK_CODES.filter(
    (code) => !res.data.find((d) => d.parkCode === code),
  );
  if (notFound.length) {
    console.warn(`\n  ⚠ Not returned by NPS API: ${notFound.join(', ')}`);
    console.warn('  These parks may use different codes or have been renamed.\n');
  }

  console.log(`\nDone — upserted ${upserted} parks.`);
  await ds.destroy();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
