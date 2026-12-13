/**
 * Fetch 5 real images for XL parks using Google Places Details API.
 * Processes parks concurrently for speed.
 *
 * Run:  npx ts-node scripts/fetch-park-images-xl.ts
 */
import 'dotenv/config';
import axios from 'axios';
import { v2 as cloudinary } from 'cloudinary';
import dataSource from '../ormconfig';
import { Park } from '../src/parks/entities/park.entity';
import { ParkPhoto } from '../src/parks/entities/park-photo.entity';
import { Repository } from 'typeorm';

const GOOGLE_API_KEY = process.env.GOOGLE_PLACES_API_KEY;
if (!GOOGLE_API_KEY) throw new Error('GOOGLE_PLACES_API_KEY is not set in .env');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const FIND_PLACE_URL  = 'https://maps.googleapis.com/maps/api/place/findplacefromtext/json';
const DETAILS_URL     = 'https://maps.googleapis.com/maps/api/place/details/json';
const PHOTO_URL       = 'https://maps.googleapis.com/maps/api/place/photo';
const MAX_PHOTOS      = 5;
const MAX_PHOTO_WIDTH = 1600;
const CONCURRENCY     = 5; // parks processed in parallel

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PlacePhoto {
  photo_reference: string;
  html_attributions: string[];
}

async function findPlaceId(park: Park): Promise<string | null> {
  const params: Record<string, string> = {
    input: park.fullName,
    inputtype: 'textquery',
    fields: 'place_id',
    key: GOOGLE_API_KEY!,
  };
  if (park.location) {
    const { lat, lng } = park.location as { lat: number; lng: number };
    params.locationbias = `circle:10000@${lat},${lng}`;
  }
  const res = await axios.get<any>(FIND_PLACE_URL, { params, timeout: 15_000 });
  return res.data.candidates?.[0]?.place_id ?? null;
}

async function getPlacePhotos(placeId: string): Promise<PlacePhoto[]> {
  const res = await axios.get<any>(DETAILS_URL, {
    params: { place_id: placeId, fields: 'photos', key: GOOGLE_API_KEY },
    timeout: 15_000,
  });
  return res.data.result?.photos ?? [];
}

async function uploadGooglePhoto(photoRef: string, publicId: string): Promise<any> {
  const url =
    `${PHOTO_URL}?maxwidth=${MAX_PHOTO_WIDTH}` +
    `&photoreference=${encodeURIComponent(photoRef)}` +
    `&key=${GOOGLE_API_KEY}`;

  const response = await axios.get(url, {
    maxRedirects: 5,
    timeout: 30_000,
    responseType: 'arraybuffer',
  });

  const buffer = Buffer.from(response.data);

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'ridejoy/parks', public_id: publicId, overwrite: true, resource_type: 'image', quality: 'auto:best' },
      (error, result) => { if (error) reject(error); else resolve(result); },
    );
    stream.end(buffer);
  });
}

// Counters (shared, updated atomically since JS is single-threaded)
let parksUpdated = 0;
let totalSaved   = 0;
let noPlaceId    = 0;
let noPhotos     = 0;
let failed       = 0;
let done         = 0;

async function processPark(park: Park, total: number, photoRepo: Repository<ParkPhoto>): Promise<void> {
  const label = `${park.parkCode} — ${park.fullName}`;

  try {
    const placeId = await findPlaceId(park);
    if (!placeId) {
      noPlaceId++;
      done++;
      process.stdout.write(`  – NO PLACE  [${done}/${total}] ${label}\n`);
      return;
    }

    const photoRefs = await getPlacePhotos(placeId);
    if (!photoRefs.length) {
      noPhotos++;
      done++;
      process.stdout.write(`  – NO PHOTOS [${done}/${total}] ${label}\n`);
      return;
    }

    const batch = photoRefs.slice(0, MAX_PHOTOS);

    // Upload all photos for this park in parallel
    const results = await Promise.allSettled(
      batch.map((ref, j) => uploadGooglePhoto(ref.photo_reference, `${park.parkCode}_xl_${j}`)
        .then(result => ({
          result,
          credit: ref.html_attributions?.[0]?.replace(/<[^>]+>/g, '') ?? null,
          sortOrder: j,
        }))
      ),
    );

    const newPhotos: Partial<ParkPhoto>[] = results
      .filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled')
      .map(({ value }) => ({
        parkId:    park.id,
        r2Path:    value.result.secure_url,
        altText:   park.fullName,
        caption:   null,
        credit:    value.credit,
        sortOrder: value.sortOrder,
      }));

    if (newPhotos.length) {
      await photoRepo.delete({ parkId: park.id });
      await photoRepo.save(photoRepo.create(newPhotos as any));
      parksUpdated++;
      totalSaved += newPhotos.length;
      done++;
      process.stdout.write(`  ✓ OK  [${done}/${total}] ${label} — ${newPhotos.length} photos\n`);
    } else {
      failed++;
      done++;
      process.stdout.write(`  ✗ FAIL [${done}/${total}] ${label} — all uploads failed\n`);
    }
  } catch (err: any) {
    failed++;
    done++;
    process.stdout.write(`  ✗ ERR  [${done}/${total}] ${label} — ${err?.message}\n`);
  }
}

async function main() {
  const ds = await dataSource.initialize();
  const parkRepo  = ds.getRepository(Park);
  const photoRepo = ds.getRepository(ParkPhoto);

  const parks = await parkRepo
    .createQueryBuilder('p')
    .select(['p.id', 'p.parkCode', 'p.fullName', 'p.states', 'p.location'])
    .where('p.is_active = true AND p.xl_approved = true')
    .andWhere(`p.park_code LIKE '%-%'`)
    .orderBy('p.full_name', 'ASC')
    .getMany();

  const total = parks.length;
  console.log(`\n${total} XL parks to process (concurrency: ${CONCURRENCY})\n`);

  // Process in chunks of CONCURRENCY
  for (let i = 0; i < parks.length; i += CONCURRENCY) {
    const chunk = parks.slice(i, i + CONCURRENCY);
    await Promise.all(chunk.map(park => processPark(park, total, photoRepo)));
    // Small pause between batches to avoid hammering Google API
    if (i + CONCURRENCY < parks.length) await sleep(500);
  }

  console.log('\n── Summary ──────────────────────────────────────');
  console.log(`  Parks updated : ${parksUpdated}`);
  console.log(`  Photos saved  : ${totalSaved}`);
  console.log(`  No place_id   : ${noPlaceId}`);
  console.log(`  No photos     : ${noPhotos}`);
  console.log(`  Failed        : ${failed}`);
  console.log(`  Parks total   : ${total}`);

  await ds.destroy();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
