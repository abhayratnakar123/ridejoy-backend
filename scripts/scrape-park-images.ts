/**
 * Scrape og:image from each state park's primary (then secondary) URL,
 * upload to Cloudinary, and save to park_photos.
 *
 * Run:    ts-node scripts/scrape-park-images.ts
 * Re-run: parks that already have photos are skipped (idempotent).
 */
import 'dotenv/config';
import axios from 'axios';
import { v2 as cloudinary } from 'cloudinary';
import dataSource from '../ormconfig';
import { Park } from '../src/parks/entities/park.entity';
import { ParkPhoto } from '../src/parks/entities/park-photo.entity';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
};

function extractOgImage(html: string, pageUrl: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
  ];

  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const url = m[1].trim();
      if (url.startsWith('//')) return 'https:' + url;
      if (url.startsWith('/')) {
        const base = new URL(pageUrl);
        return `${base.origin}${url}`;
      }
      return url;
    }
  }
  return null;
}

async function fetchOgImage(pageUrl: string): Promise<string | null> {
  try {
    const res = await axios.get<string>(pageUrl, {
      headers: HEADERS,
      timeout: 20_000,
      maxRedirects: 5,
      responseType: 'text',
    });
    return extractOgImage(res.data, pageUrl);
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const ds = await dataSource.initialize();
  const parkRepo = ds.getRepository(Park);
  const photoRepo = ds.getRepository(ParkPhoto);

  // State parks only (not FED-*), xl_approved, have a URL, no photos yet
  const parks = await parkRepo
    .createQueryBuilder('p')
    .leftJoin('park_photos', 'ph', 'ph.park_id = p.id')
    .where('p.xl_approved = true')
    .andWhere('p.xl_destination_id IS NOT NULL')
    .andWhere("p.xl_destination_id NOT LIKE 'FED-%'")
    .andWhere('(p.xl_primary_url IS NOT NULL OR p.xl_secondary_url IS NOT NULL)')
    .andWhere('ph.id IS NULL')
    .getMany();

  console.log(`\nFound ${parks.length} state parks to scrape\n`);

  let scraped = 0;
  let noImage = 0;
  let failed = 0;

  for (let i = 0; i < parks.length; i++) {
    const park = parks[i];
    const label = `[${i + 1}/${parks.length}] ${park.xlDestinationId} — ${park.fullName}`;

    // Try primary URL first, fall back to secondary
    let ogImageUrl: string | null = null;

    if (park.xlPrimaryUrl) {
      ogImageUrl = await fetchOgImage(park.xlPrimaryUrl);
    }
    if (!ogImageUrl && park.xlSecondaryUrl) {
      ogImageUrl = await fetchOgImage(park.xlSecondaryUrl);
    }

    if (!ogImageUrl) {
      console.log(`  – SKIP  ${label} — no og:image found`);
      noImage++;
      await sleep(1_000);
      continue;
    }

    try {
      const result = await (cloudinary.uploader as any).upload(ogImageUrl, {
        folder: 'ridejoy/parks',
        public_id: `${park.parkCode}_scraped_0`,
        overwrite: false,
        resource_type: 'image',
        quality: 'auto:best',
      });

      await photoRepo.save(
        photoRepo.create({
          parkId: park.id,
          r2Path: result.secure_url,
          npsSourceUrl: ogImageUrl,
          altText: park.fullName,
          caption: null,
          credit: null,
          sortOrder: 0,
        }),
      );

      console.log(`  ✓ OK    ${label}`);
      scraped++;
    } catch (err: any) {
      console.warn(`  ✗ FAIL  ${label} — ${err?.message ?? err}`);
      failed++;
    }

    // 2 s between requests — be polite to park websites
    await sleep(2_000);
  }

  console.log('\n── Summary ──────────────────────────────────────');
  console.log(`  Scraped  : ${scraped}`);
  console.log(`  No image : ${noImage}`);
  console.log(`  Failed   : ${failed}`);
  console.log(`  Total    : ${parks.length}`);

  await ds.destroy();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
