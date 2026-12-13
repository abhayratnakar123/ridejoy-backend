/**
 * Fetch park images via Google Places API and save to Cloudinary + park_photos.
 *
 * Run:    npx ts-node scripts/fetch-park-images-google.ts
 * Re-run: parks that already have photos are skipped (idempotent).
 *
 * Requires env:
 *   GOOGLE_PLACES_API_KEY  — Google Cloud key with Places API enabled
 *   CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET
 *   DATABASE_URL
 */
import 'dotenv/config';
import axios from 'axios';
import { v2 as cloudinary } from 'cloudinary';
import dataSource from '../ormconfig';
import { Park } from '../src/parks/entities/park.entity';
import { ParkPhoto } from '../src/parks/entities/park-photo.entity';

const GOOGLE_API_KEY = process.env.GOOGLE_PLACES_API_KEY;
if (!GOOGLE_API_KEY) throw new Error('GOOGLE_PLACES_API_KEY is not set in .env');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const FIND_PLACE_URL = 'https://maps.googleapis.com/maps/api/place/findplacefromtext/json';
const PHOTO_URL = 'https://maps.googleapis.com/maps/api/place/photo';
const MAX_PHOTOS_PER_PARK = 3;
const MAX_PHOTO_WIDTH = 1600;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PlacePhoto {
  photo_reference: string;
  html_attributions: string[];
}

async function findPlacePhotos(parkName: string): Promise<PlacePhoto[]> {
  const res = await axios.get<any>(FIND_PLACE_URL, {
    params: {
      input: parkName,
      inputtype: 'textquery',
      fields: 'place_id,name,photos',
      key: GOOGLE_API_KEY,
    },
    timeout: 15_000,
  });

  const candidates: any[] = res.data.candidates ?? [];
  if (!candidates.length) return [];

  // Use first candidate (best match)
  return candidates[0].photos ?? [];
}

function buildPhotoUrl(photoReference: string): string {
  return (
    `${PHOTO_URL}?maxwidth=${MAX_PHOTO_WIDTH}` +
    `&photoreference=${encodeURIComponent(photoReference)}` +
    `&key=${GOOGLE_API_KEY}`
  );
}

async function resolveRedirect(url: string): Promise<string> {
  // Google Places photo endpoint returns a redirect — follow it to get the real image URL
  const res = await axios.get(url, {
    maxRedirects: 5,
    timeout: 15_000,
    responseType: 'arraybuffer',
    validateStatus: (s) => s < 400,
  });
  // After redirect, the final URL is in res.request.res.responseUrl (axios)
  return (res.request as any)?.res?.responseUrl ?? url;
}

async function main() {
  const ds = await dataSource.initialize();
  const parkRepo = ds.getRepository(Park);
  const photoRepo = ds.getRepository(ParkPhoto);

  // All parks that have no photos yet
  const parks = await parkRepo
    .createQueryBuilder('p')
    .leftJoin('park_photos', 'ph', 'ph.park_id = p.id')
    .where('ph.id IS NULL')
    .orderBy('p.full_name', 'ASC')
    .getMany();

  console.log(`\nFound ${parks.length} parks without photos\n`);

  let saved = 0;
  let noResults = 0;
  let failed = 0;

  for (let i = 0; i < parks.length; i++) {
    const park = parks[i];
    const label = `[${i + 1}/${parks.length}] ${park.parkCode} — ${park.fullName}`;

    let photos: PlacePhoto[] = [];
    try {
      photos = await findPlacePhotos(park.fullName);
    } catch (err: any) {
      console.warn(`  ✗ SEARCH FAIL  ${label} — ${err?.message}`);
      failed++;
      await sleep(2_000);
      continue;
    }

    if (!photos.length) {
      console.log(`  – SKIP  ${label} — no Google photos`);
      noResults++;
      await sleep(1_000);
      continue;
    }

    const batch = photos.slice(0, MAX_PHOTOS_PER_PARK);
    let savedForPark = 0;

    for (let j = 0; j < batch.length; j++) {
      const photo = batch[j];
      const photoUrl = buildPhotoUrl(photo.photo_reference);
      const credit = photo.html_attributions?.[0]?.replace(/<[^>]+>/g, '') ?? null;

      try {
        const finalUrl = await resolveRedirect(photoUrl);

        const result = await (cloudinary.uploader as any).upload(finalUrl, {
          folder: 'ridejoy/parks',
          public_id: `${park.parkCode}_google_${j}`,
          overwrite: false,
          resource_type: 'image',
          quality: 'auto:best',
        });

        await photoRepo.save(
          photoRepo.create({
            parkId: park.id,
            r2Path: result.secure_url,
            npsSourceUrl: finalUrl,
            altText: park.fullName,
            caption: null,
            credit,
            sortOrder: j,
          }),
        );

        savedForPark++;
      } catch (err: any) {
        console.warn(`    ✗ PHOTO ${j} FAIL — ${err?.message}`);
      }

      await sleep(500);
    }

    if (savedForPark > 0) {
      console.log(`  ✓ OK    ${label} — ${savedForPark} photo(s) saved`);
      saved += savedForPark;
    } else {
      console.log(`  – SKIP  ${label} — all photo uploads failed`);
      failed++;
    }

    // Be polite to the API
    await sleep(1_500);
  }

  console.log('\n── Summary ──────────────────────────────────────');
  console.log(`  Photos saved : ${saved}`);
  console.log(`  No results   : ${noResults}`);
  console.log(`  Failed       : ${failed}`);
  console.log(`  Parks total  : ${parks.length}`);

  await ds.destroy();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
