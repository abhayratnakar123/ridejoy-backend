/**
 * Replace park photos with official high-quality NPS images.
 *
 * Run:  npx ts-node scripts/fetch-park-images-nps.ts
 *
 * - Only processes NPS parks (parkCode with no "-", e.g. "yell", "grca")
 * - Calls NPS API in batches of 50, downloads all images per park
 * - Uploads to Cloudinary, replaces existing park_photos rows
 * - Saves up to MAX_PHOTOS_PER_PARK images per park
 *
 * Requires env: DATABASE_URL, NPS_API_KEY,
 *               CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET
 */
import 'dotenv/config';
import axios from 'axios';
import { v2 as cloudinary } from 'cloudinary';
import dataSource from '../ormconfig';
import { Park } from '../src/parks/entities/park.entity';
import { ParkPhoto } from '../src/parks/entities/park-photo.entity';

const NPS_API_KEY = process.env.NPS_API_KEY;
if (!NPS_API_KEY) throw new Error('NPS_API_KEY is not set in .env');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const NPS_BASE = 'https://developer.nps.gov/api/v1';
const MAX_PHOTOS_PER_PARK = 5;
const BATCH_SIZE = 50;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface NpsImage {
  url: string;
  title: string;
  altText: string;
  caption: string;
  credit: string;
}

interface NpsPark {
  parkCode: string;
  images: NpsImage[];
}

async function fetchNpsImages(parkCodes: string[]): Promise<NpsPark[]> {
  const res = await axios.get<any>(`${NPS_BASE}/parks`, {
    params: {
      parkCode: parkCodes.join(','),
      fields: 'images',
      limit: parkCodes.length,
      api_key: NPS_API_KEY,
    },
    timeout: 30_000,
  });
  return (res.data.data ?? []).map((p: any) => ({
    parkCode: p.parkCode,
    images: (p.images ?? []) as NpsImage[],
  }));
}

async function main() {
  const ds = await dataSource.initialize();
  const parkRepo = ds.getRepository(Park);
  const photoRepo = ds.getRepository(ParkPhoto);

  // Only NPS parks — parkCode has no hyphen (xl parks use codes like "wi-016")
  const parks = await parkRepo
    .createQueryBuilder('p')
    .select(['p.id', 'p.parkCode', 'p.fullName'])
    .where('p.is_active = true AND p.xl_approved = true')
    .andWhere(`p.park_code NOT LIKE '%-%'`)
    .orderBy('p.full_name', 'ASC')
    .getMany();

  console.log(`\n${parks.length} NPS parks to process\n`);

  let totalSaved = 0;
  let parksUpdated = 0;
  let noImages = 0;
  let failed = 0;

  for (let i = 0; i < parks.length; i += BATCH_SIZE) {
    const batch = parks.slice(i, i + BATCH_SIZE);
    const codes = batch.map((p) => p.parkCode);

    let npsBatch: NpsPark[] = [];
    try {
      npsBatch = await fetchNpsImages(codes);
    } catch (err: any) {
      console.warn(`  ✗ NPS API batch ${i}–${i + BATCH_SIZE} failed: ${err?.message}`);
      failed += batch.length;
      await sleep(5_000);
      continue;
    }

    const npsMap = new Map(npsBatch.map((p) => [p.parkCode, p.images]));

    for (const park of batch) {
      const images = npsMap.get(park.parkCode) ?? [];
      const label = `${park.parkCode} — ${park.fullName}`;

      if (!images.length) {
        console.log(`  – SKIP  ${label} — no NPS images`);
        noImages++;
        continue;
      }

      const toProcess = images.slice(0, MAX_PHOTOS_PER_PARK);
      let savedCount = 0;
      const newPhotos: Partial<ParkPhoto>[] = [];

      for (let j = 0; j < toProcess.length; j++) {
        const img = toProcess[j];
        if (!img.url) continue;

        try {
          const result = await (cloudinary.uploader as any).upload_large(img.url, {
            folder: 'ridejoy/parks',
            public_id: `${park.parkCode}_nps_${j}`,
            overwrite: true,
            resource_type: 'image',
            quality: 'auto:best',
            chunk_size: 6_000_000,
          });

          newPhotos.push({
            parkId: park.id,
            r2Path: result.secure_url,
            npsSourceUrl: img.url,
            altText: img.altText || img.title || park.fullName,
            caption: img.caption || null,
            credit: img.credit || 'NPS',
            sortOrder: j,
          });

          savedCount++;
        } catch (err: any) {
          console.warn(`    ✗ Photo ${j} upload failed — ${err?.message}`);
        }

        await sleep(300);
      }

      if (newPhotos.length) {
        // Replace existing photos with NPS official ones
        await photoRepo.delete({ parkId: park.id });
        await photoRepo.save(photoRepo.create(newPhotos as any));
        console.log(`  ✓ OK    ${label} — ${savedCount} NPS photo(s) saved`);
        parksUpdated++;
        totalSaved += savedCount;
      } else {
        console.log(`  – SKIP  ${label} — all uploads failed`);
        failed++;
      }
    }

    if (i + BATCH_SIZE < parks.length) {
      await sleep(2_000);
    }
  }

  console.log('\n── Summary ──────────────────────────────────────');
  console.log(`  Parks updated : ${parksUpdated}`);
  console.log(`  Photos saved  : ${totalSaved}`);
  console.log(`  No NPS images : ${noImages}`);
  console.log(`  Failed        : ${failed}`);
  console.log(`  Parks total   : ${parks.length}`);

  await ds.destroy();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
