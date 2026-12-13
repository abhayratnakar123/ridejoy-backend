import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Some overseas trips were saved with the default country "US" and the place
 * in the state field ("Scottish Borders, Scotland", "Lazio, Italy"). A US
 * listing always has a two-letter state, so set the real country from the
 * last part of the state text.
 */
const NAMES: [string, string][] = [
  ['scotland', 'GB'], ['wales', 'GB'], ['england', 'GB'], ['northern ireland', 'GB'], ['united kingdom', 'GB'], ['uk', 'GB'],
  ['ireland', 'IE'], ['italy', 'IT'], ['spain', 'ES'], ['portugal', 'PT'], ['france', 'FR'], ['germany', 'DE'],
  ['iceland', 'IS'], ['norway', 'NO'], ['sweden', 'SE'], ['finland', 'FI'], ['denmark', 'DK'], ['netherlands', 'NL'],
  ['belgium', 'BE'], ['austria', 'AT'], ['switzerland', 'CH'], ['slovenia', 'SI'], ['croatia', 'HR'], ['romania', 'RO'],
  ['hungary', 'HU'], ['poland', 'PL'], ['czechia', 'CZ'], ['czech republic', 'CZ'], ['greece', 'GR'], ['turkey', 'TR'],
  ['türkiye', 'TR'], ['bulgaria', 'BG'], ['estonia', 'EE'], ['morocco', 'MA'], ['tunisia', 'TN'], ['egypt', 'EG'],
  ['kenya', 'KE'], ['tanzania', 'TZ'], ['botswana', 'BW'], ['namibia', 'NA'], ['south africa', 'ZA'],
  ['canada', 'CA'], ['mexico', 'MX'], ['argentina', 'AR'], ['chile', 'CL'], ['peru', 'PE'], ['brazil', 'BR'],
  ['uruguay', 'UY'], ['costa rica', 'CR'], ['belize', 'BZ'], ['ecuador', 'EC'], ['colombia', 'CO'],
  ['australia', 'AU'], ['new zealand', 'NZ'], ['mongolia', 'MN'], ['india', 'IN'], ['indonesia', 'ID'],
  ['bali', 'ID'], ['jordan', 'JO'], ['kyrgyzstan', 'KG'], ['bhutan', 'BT'],
];

export class FixOverseasCountry1792600000000 implements MigrationInterface {
  name = 'FixOverseasCountry1792600000000';

  public async up(q: QueryRunner): Promise<void> {
    const values = NAMES.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ');
    await q.query(
      `UPDATE properties p
          SET country = m.code
         FROM (VALUES ${values}) AS m(name, code)
        WHERE upper(coalesce(p.country, 'US')) = 'US'
          AND p.state IS NOT NULL
          AND p.state !~ '^\\s*[A-Za-z]{2}\\s*$'
          AND lower(trim(regexp_replace(p.state, '^.*,', ''))) = m.name`,
      NAMES.flat(),
    );
  }

  public async down(): Promise<void> {
    // Data fix only; the old values were wrong.
  }
}
