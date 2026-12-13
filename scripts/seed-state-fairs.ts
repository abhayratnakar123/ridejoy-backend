/**
 * Seeds the main state fair of each state into `fairgrounds`.
 *
 *   npm run seed:state-fairs           # seed (idempotent)
 *   npm run seed:state-fairs -- --dry  # print what would happen
 *
 * Names and cities come from scripts/data/state-fairs.json (sourced from
 * Wikipedia's state fair list). Pins are geocoded with OpenStreetMap's
 * Nominatim at its 1 request/second limit; a fair it can't place confidently
 * is seeded without a pin. Everything arrives unpublished for an admin to check.
 *
 * Re-running is safe: rows are matched by slug, and a fairground already
 * listed near the pin (e.g. imported from OpenStreetMap) is marked as a
 * state fair instead of being duplicated. Rows an admin has edited are left
 * alone.
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import dataSource from '../ormconfig';
import { Fairground } from '../src/fairgrounds/entities/fairground.entity';
import { US_STATE_NAMES } from '../src/parks/us-states';
import { fairgroundSlug } from '../src/sync/osm/fairground-helpers';

interface FairRow {
  state: string;
  fair: string;
  city: string | null;
  county?: string;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'RideJoy/1.0 (+https://ridejoy.com; dev@ridejoy.com)';
const NEAR_METERS = 2000;
const DRY = process.argv.includes('--dry');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The fair's grounds, by name first ("Iowa State Fair, Des Moines, Iowa").
 * Only answers that look like a place (not a whole city) are accepted, so a
 * miss leaves the pin empty rather than dropping it on a downtown.
 */
async function geocode(row: FairRow): Promise<{ lat: number; lng: number; label: string } | null> {
  const where = [row.city, row.county ? `${row.county} County` : null, US_STATE_NAMES[row.state]]
    .filter(Boolean)
    .join(', ');
  for (const q of [`${row.fair}, ${where}`, `${row.fair} fairgrounds, ${where}`]) {
    const url = `${NOMINATIM}?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(q)}`;
    await sleep(1100);
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) continue;
    const [hit] = (await res.json()) as { lat: string; lon: string; display_name: string; addresstype?: string }[];
    if (!hit) continue;
    if (['city', 'town', 'village', 'county', 'state', 'municipality'].includes(hit.addresstype ?? '')) continue;
    // The answer must be in the fair's own town: "Rutland County" doesn't
    // count for Rutland (a street in Fair Haven matched that way).
    const parts = hit.display_name.split(',').map((s) => s.trim().toLowerCase());
    const town = (row.city ?? (row.county ? `${row.county} County` : '')).toLowerCase();
    if (town && !parts.includes(town)) continue;
    return { lat: Number(hit.lat), lng: Number(hit.lon), label: hit.display_name };
  }
  return null;
}

async function seed(ds: DataSource) {
  const repo = ds.getRepository(Fairground);
  const data = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'data', 'state-fairs.json'), 'utf8'),
  ) as { source: string; fairs: FairRow[] };

  const tally = { created: 0, updated: 0, markedExisting: 0, skippedEdited: 0, noPin: 0 };

  for (const row of data.fairs) {
    const slug = fairgroundSlug(row.fair, row.state);
    const existing = await repo.findOne({ where: { slug } });
    if (existing?.manuallyEdited) {
      tally.skippedEdited++;
      console.log(`skip (edited by an admin)  ${slug}`);
      continue;
    }

    const pin = existing?.location ? null : await geocode(row);
    if (!pin && !existing?.location) tally.noPin++;

    // No pin to compare by: a "… State Fair…" fairground already listed in
    // the state (typically from OpenStreetMap) is this one.
    if (!existing && !pin) {
      const named = await repo
        .createQueryBuilder('f')
        .where('f.state = :state AND f.slug <> :slug', { state: row.state, slug })
        .andWhere(`f.name ILIKE '%state fair%'`)
        .getOne();
      if (named) {
        tally.markedExisting++;
        console.log(`mark as state fair        ${named.slug}  (same state, named like ${row.fair})`);
        if (!DRY && !named.manuallyEdited) await repo.update({ id: named.id }, { isStateFair: true });
        continue;
      }
    }

    if (!existing && pin) {
      // Already listed nearby — from OSM, or typed in: flag that one instead.
      const near = await repo
        .createQueryBuilder('f')
        .where('f.location IS NOT NULL')
        .andWhere(
          'ST_DWithin(f.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :m)',
          { lat: pin.lat, lng: pin.lng, m: NEAR_METERS },
        )
        .getOne();
      if (near) {
        tally.markedExisting++;
        console.log(`mark as state fair        ${near.slug}  (near ${row.fair})`);
        if (!DRY && !near.manuallyEdited) await repo.update({ id: near.id }, { isStateFair: true });
        continue;
      }
    }

    const fields: Partial<Fairground> = {
      name: row.fair,
      description: `Home of the ${row.fair}.`,
      state: row.state,
      city: row.city,
      county: row.county ?? null,
      source: 'state_fair',
      isStateFair: true,
      ...(pin ? { location: { lat: pin.lat, lng: pin.lng } } : {}),
    };

    if (existing) {
      tally.updated++;
      console.log(`update                    ${slug}${pin ? `  → ${pin.label}` : ''}`);
      if (!DRY) await repo.update({ id: existing.id }, fields as Parameters<typeof repo.update>[1]);
    } else {
      tally.created++;
      console.log(`create                    ${slug}${pin ? `  → ${pin.label}` : '  (no pin found)'}`);
      if (!DRY) await repo.save(repo.create({ ...fields, slug, published: false }));
    }
  }

  console.log(`\n${DRY ? '[dry run] ' : ''}source: ${data.source}`);
  console.log(JSON.stringify(tally));
}

(async () => {
  const ds = await dataSource.initialize();
  try {
    await seed(ds);
  } finally {
    await ds.destroy();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
