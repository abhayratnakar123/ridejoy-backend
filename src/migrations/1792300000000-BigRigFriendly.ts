import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Big-rig friendly: guests can say so in their review, and the first stops
 * the RideJoy team reviewed (Nov 2026) are tagged here. Ids that do not
 * exist (e.g. on staging) are simply skipped.
 */
const BIG_RIG_FRIENDLY = [
  '37a072be-0898-4e1e-8d1b-ace695994514',
  'bbbe60e9-b12b-4683-852a-51889ee9dd06',
  '8d169861-8e25-4410-99fb-c8de1d8be18c',
  'bf6e3d83-99ca-496c-aac0-c7336263bad1',
  '556d3b50-2a47-45fe-8f8c-dbaa9a5d26e8',
  'f08c89db-af16-4b2a-8b81-8916521fc95c',
  '9899da68-182b-4a34-97c5-592aa73b3903',
  'a3c5157e-08d4-4f35-b02a-46163912484a',
  'b80cf6d8-3901-4274-917a-353eaa209f35',
  '6729d32c-4a44-46ab-b1f4-befdaf8737d2',
  '577dd77a-8459-40d7-9d04-87ebe0ca7cdf',
  '3708c0cf-4901-4b61-a386-b45d069d3dbb',
  'e3757c71-da90-49b9-844f-907c61755fff',
  '333d7aff-15b4-447d-92a6-19418659b586',
  'eba20195-2f38-458b-b18f-aa386a8c6048',
  'f48edd67-1ab4-4221-aabb-9763fc5da995',
  '27a70939-77c1-4147-9d81-f3218cd56f09',
  '6a4cb488-cb93-4fb5-9bf1-48be2cf75080',
];

export class BigRigFriendly1792300000000 implements MigrationInterface {
  name = 'BigRigFriendly1792300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS big_rig_friendly boolean`,
    );
    await q.query(
      `UPDATE properties
          SET amenities = jsonb_set(COALESCE(amenities, '{}'::jsonb), '{bigRigFriendly}', 'true'::jsonb, true)
        WHERE id = ANY($1::uuid[])
          AND jsonb_typeof(COALESCE(amenities, '{}'::jsonb)) = 'object'`,
      [BIG_RIG_FRIENDLY],
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE reviews DROP COLUMN IF EXISTS big_rig_friendly`);
  }
}
