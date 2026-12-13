/**
 * Saved horses have no table of their own — each is an element of the untyped
 * `traveler_profiles.horses` jsonb array, written through by the onboarding
 * form with an id the app generates client-side. Bookings point at those ids
 * through `booking_horses` (one row per horse), with
 * `bookings.saved_horse_id` still mirroring the first for older clients.
 *
 * Two surfaces read them (the horse-by-id endpoint and the horse embedded in a
 * host's booking), so the key-picking lives here rather than being written
 * twice and drifting. The stored spelling is what the form actually writes:
 * `photoUri`, not the `photoUrl` the older profile DTO documents, and
 * `birthdayLabel` as a display string rather than a date.
 */

/** Keys this mapper understands; anything else is passthrough `extra`. */
export const KNOWN_HORSE_KEYS = new Set([
  'id',
  'name',
  'breed',
  'breedOther',
  'gender',
  'size',
  'birthdayLabel',
  'birthday',
  'photoUri',
  'photoUrl',
  'foreverLoved',
  'certificates',
  'certificateUri',
  'certificateUrl',
  'certificateType',
  'certificateIssuedOn',
  'certificateExpiresOn',
  'healthCertificateUri',
  'healthCertificateFileName',
  'vaccinationRecordUri',
  'vaccinationRecordFileName',
]);

/**
 * The per-document key pairs the mobile app writes today — `<prefix>Uri` and
 * `<prefix>FileName` for each document type, rather than a `certificates` array.
 */
const NAMED_DOCUMENTS = [
  { prefix: 'healthCertificate', type: 'health_certificate' },
  { prefix: 'vaccinationRecord', type: 'vaccination' },
] as const;

/** Per-certificate keys claimed below; the rest survive in its own `extra`. */
const KNOWN_CERTIFICATE_KEYS = new Set([
  'type',
  'uri',
  'url',
  'name',
  'issuedOn',
  'issuedAt',
  'expiresOn',
  'expiresAt',
]);

/**
 * One uploaded document for a horse — a Coggins, a vaccination record, or
 * anything else the traveler attaches.
 *
 * `expiresOn` carries the weight here: a Coggins is only valid 6–12 months, so
 * a host looking at the booking needs to know whether the document is current
 * without opening it. Dates stay strings, exactly as the app wrote them, rather
 * than being parsed into a Date that would invent a timezone the app never
 * meant.
 */
export interface HorseCertificate {
  type: string | null;
  uri: string | null;
  name: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  /** Anything on the certificate this mapper does not model yet. */
  extra: Record<string, unknown> | null;
}

export interface HorseFields {
  id: string;
  name: string | null;
  breed: string | null;
  breedOther: string | null;
  gender: string | null;
  size: string | null;
  birthdayLabel: string | null;
  photoUri: string | null;
  foreverLoved: boolean | null;
  /** Always an array — empty when the horse has no documents attached. */
  certificates: HorseCertificate[];
}

/** Reads a non-empty string off a jsonb object, or null. */
function str(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * Collects a horse's documents into one array.
 *
 * Three write shapes are accepted, and combined when more than one is present.
 * The array form `certificates: [{…}]` is the most expressive — a horse
 * routinely carries both a Coggins and vaccination records. The flat
 * `certificateUri` / `certificateType` / `certificateExpiresOn` trio is folded
 * in as a single entry. The named pairs in `NAMED_DOCUMENTS`
 * (`healthCertificateUri` + `healthCertificateFileName`, and the same for
 * `vaccinationRecord`) are what the mobile app actually writes, each becoming
 * one entry with the file name as its `name`.
 */
export function normalizeCertificates(
  horse: Record<string, unknown>,
): HorseCertificate[] {
  const certificates: HorseCertificate[] = [];

  const toCertificate = (raw: Record<string, unknown>): HorseCertificate => {
    const extras = Object.entries(raw).filter(
      ([k]) => !KNOWN_CERTIFICATE_KEYS.has(k),
    );
    return {
      type: str(raw, 'type'),
      uri: str(raw, 'uri') ?? str(raw, 'url'),
      name: str(raw, 'name'),
      issuedOn: str(raw, 'issuedOn') ?? str(raw, 'issuedAt'),
      expiresOn: str(raw, 'expiresOn') ?? str(raw, 'expiresAt'),
      extra: extras.length > 0 ? Object.fromEntries(extras) : null,
    };
  };

  const list = horse.certificates;
  if (Array.isArray(list)) {
    certificates.push(
      ...list
        .filter(
          (c): c is Record<string, unknown> =>
            !!c && typeof c === 'object' && !Array.isArray(c),
        )
        .map(toCertificate),
    );
  } else {
    // Flat single-document form.
    const flatUri =
      str(horse, 'certificateUri') ?? str(horse, 'certificateUrl');
    const flatType = str(horse, 'certificateType');
    const flatIssued = str(horse, 'certificateIssuedOn');
    const flatExpires = str(horse, 'certificateExpiresOn');
    if (flatUri || flatType || flatIssued || flatExpires) {
      certificates.push({
        type: flatType,
        uri: flatUri,
        name: null,
        issuedOn: flatIssued,
        expiresOn: flatExpires,
        extra: null,
      });
    }
  }

  // Named per-document form — one entry per uri / file-name pair.
  for (const { prefix, type } of NAMED_DOCUMENTS) {
    const uri = str(horse, `${prefix}Uri`);
    const fileName = str(horse, `${prefix}FileName`);
    if (uri || fileName) {
      certificates.push({
        type,
        uri,
        name: fileName,
        issuedOn: null,
        expiresOn: null,
        extra: null,
      });
    }
  }

  return certificates;
}

/** Maps one raw jsonb horse onto the fields every surface shows. */
export function normalizeHorse(horse: Record<string, unknown>): HorseFields {
  const str = (key: string): string | null => {
    const v = horse[key];
    return typeof v === 'string' && v.length > 0 ? v : null;
  };

  return {
    certificates: normalizeCertificates(horse),
    id: String(horse.id),
    name: str('name'),
    breed: str('breed'),
    breedOther: str('breedOther'),
    gender: str('gender'),
    size: str('size'),
    // Both spellings are accepted: the documented DTO and the form path that
    // actually writes these rows disagree, and only the form path has run.
    birthdayLabel: str('birthdayLabel') ?? str('birthday'),
    photoUri: str('photoUri') ?? str('photoUrl'),
    foreverLoved:
      typeof horse.foreverLoved === 'boolean' ? horse.foreverLoved : null,
  };
}

/** The keys `normalizeHorse` did not claim, or null when there are none. */
export function extraHorseKeys(
  horse: Record<string, unknown>,
): Record<string, unknown> | null {
  const entries = Object.entries(horse).filter(
    ([k]) => !KNOWN_HORSE_KEYS.has(k),
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/**
 * Looks up horses by id across every traveler profile in one query.
 *
 * `runner` is whatever can run raw SQL (a DataSource or an EntityManager) — the
 * jsonb array has to be unnested, which the repository API cannot express.
 * `jsonb_typeof = 'array'` skips the profiles whose `horses` is null.
 */
export async function loadHorsesByIds(
  runner: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  horseIds: string[],
): Promise<
  Map<string, { ownerUserId: string; horse: Record<string, unknown> }>
> {
  const map = new Map<
    string,
    { ownerUserId: string; horse: Record<string, unknown> }
  >();
  if (horseIds.length === 0) return map;

  const rows = (await runner.query(
    `SELECT tp.user_id, h AS horse
     FROM traveler_profiles tp, jsonb_array_elements(tp.horses) h
     WHERE jsonb_typeof(tp.horses) = 'array' AND h->>'id' = ANY($1)`,
    [horseIds],
  )) as Array<{ user_id: string; horse: Record<string, unknown> }>;

  for (const row of rows) {
    map.set(String(row.horse.id), {
      ownerUserId: row.user_id,
      horse: row.horse,
    });
  }
  return map;
}
