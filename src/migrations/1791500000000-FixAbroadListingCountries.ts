import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * About 100 rides abroad (Ireland, Spain, Kenya, New Zealand…) were saved with
 * the column default country 'US', so country search and the app's
 * rides-abroad collections couldn't find them. This sets each one's real
 * ISO country code, read from the location already written on the listing
 * ("Galway, Ireland" → IE). Only rows still marked 'US' (or empty) change, so
 * a host's own later correction is never overwritten.
 */
const COUNTRY_BY_PROPERTY: Record<string, string[]> = {
  AR: [
    '361dbef4-8f69-4b04-a6a2-b37191c3c4b7',
    'a61e86a0-400b-4ca2-96b9-3a90764f301f',
    'd9698845-a3c0-48bb-97b8-0dd80ab18eaf',
  ],
  AU: [
    '35592320-5b8e-4965-8b6d-2a6d7efaddaa',
    'dfdc700a-9cbb-44fb-811c-f52c702f3e79',
  ],
  BW: ['c437e3ce-0186-4add-a481-9eb5d39c67cd'],
  CA: [
    '2241d64c-fd32-4428-b20c-89adfb399333',
    '24a952cb-5d96-42c1-a493-20f338b4a8a8',
    '547c0421-6445-440d-855e-3248f7830327',
    'b05268c0-4b74-4bdd-98a9-c9695c05fdba',
  ],
  ES: [
    '04d9a047-175e-49c6-932e-e65aca1e2020',
    '0aa62118-e8e7-4c06-8845-5b3d41554661',
    '0ef76996-6f33-405e-b89a-c6e157132a1b',
    '104b02be-9447-47af-a5b0-7ff045deb50d',
    '2047b55b-200d-4f58-9df7-0c235ae408c3',
    '426753bf-6d8e-4d74-a0ad-1107d0bd5b00',
    '494ed4db-c07b-4428-9e3c-1a471937bd4c',
    '571d63ce-107d-4946-b9b1-5fd10759f3d2',
    '5d57ce79-320b-4d85-ad79-05d48c90e90b',
    '5f8c9edf-0c21-4b7e-a542-15c9c5b66f22',
    '9751aa82-052e-4cab-b235-206dcae7a65c',
    'a0c3f366-a98c-4f29-91a0-cbb906435da5',
    'a9b57b85-518d-41fc-b908-d788e2e609db',
    'c15979ee-e0b7-41d2-9e91-f571522eca41',
    'ca5e6f51-b870-4200-af79-2bbef40d8cdf',
    'dbb84b5a-2220-4420-b372-adddd213b590',
  ],
  FR: [
    '1eb71084-09c1-4ce3-9345-2ca428b13aa0',
    '351c2262-50bc-4637-9583-bf6f088fc36f',
    '5f1cb401-3a9f-4d1b-8aee-c0b40d835d92',
    '5f42404e-0b6f-4a67-9384-92713f2dac36',
    '70772cb9-5867-4b35-9f63-160c2769ab99',
    '8c3fd3de-441c-4749-a453-6e184e95412a',
    'a2e5c168-1d74-4de3-91aa-45f6bf970f7f',
    'd5b64961-ac8c-4333-8a85-1657185ebe42',
    'de91a8ab-00cb-4203-970e-cd874e2146ac',
    'e1bf734c-f481-4019-b2c2-0b76d3160009',
    'f8e4bb00-9293-4143-9777-03649eda1f22',
    'fec02ea3-16db-4984-94c3-183b45be842a',
  ],
  GB: [
    '0445212d-713f-4e00-96ab-3b11bb4a2e31',
    '2abcbd85-60cc-4980-af74-8a648b3c42d5',
    '48ae35c6-3665-4a1c-ad35-93913b375e76',
    '49522711-5f08-4fe9-99ed-998ab1fd9a0f',
    'be7515ac-c520-4b18-8307-0b1cbc8d9a61',
    'c93f87ff-7b5d-4001-a7b3-89d3ab785299',
    'fa1152d4-f728-4316-b292-ac57a833a3a2',
  ],
  HR: [
    '4aab84ec-adc9-4254-80a4-3b435b70b73d',
    'b654ab69-3011-4e56-8c9e-fbf5d9c189cd',
  ],
  ID: ['4103ceeb-40f4-4dd9-a91a-a392e70bf2a4'],
  IE: [
    '15d03b77-18f0-4923-b7ee-9b32bd252f10',
    '2f41c29e-b588-4b3c-bcb1-061f37a69638',
    '36d8b1dc-2c88-4193-907d-643509864eef',
    '3c62b912-3dc0-40ad-affe-cf1737505dbd',
    '513ee389-1207-4f1a-bab5-a7b55050648c',
    '70aa5917-db69-47e2-987b-9569919f9dac',
    '79a926f3-f858-4ccb-b82e-ba3afc39c8b6',
    '90153c3f-b73e-4b70-9ed7-8b4432b65613',
    '9619a411-67f7-478a-9d2a-ab506c52dbe0',
  ],
  IS: [
    '20064855-407a-4d21-a010-62e320a447b7',
    '3b5d2328-664c-4f0d-8ee5-51f680e8000d',
    '5a7849be-cae8-41be-a5ed-6a3a1c3a96f9',
    '8341289d-5d1f-4948-bb4b-e26f59fa6787',
    'ea7d4232-ac36-409c-bf5d-3c0858390b25',
    'fea96ecd-1f43-444d-9548-bd7ba6f08437',
  ],
  IT: [
    '385322e8-e5b4-4a14-b57f-d84222cd5b36',
    '755ee343-4d94-4a2e-93c4-c1d8b8d6dfb0',
    'bb9dbe5e-92d0-43b4-b662-ebfc1d7a2d21',
  ],
  JO: ['0db05522-5131-445f-a437-c7829230d061'],
  KE: [
    '2a3afb4f-8201-4104-ae3a-f860ee50efde',
    'a8b885e7-df1d-4165-8e48-6d3478efd397',
    'b0276c50-571d-4b4f-abeb-bf36c16ef903',
    'e800532a-bfa9-4275-88ef-90f51103d54a',
  ],
  MX: [
    '15cf6a84-bec2-428b-97ac-701a766696c6',
    'cd61d1e7-d690-4b97-a04a-c648564ef5e4',
  ],
  NA: [
    '71093aad-791a-4d1e-9021-5dae6c675737',
    'a94ed073-8c1d-4df5-b041-371914377bc2',
  ],
  NO: [
    '01dd6a82-8d27-409d-ab0c-87b81916e293',
    '5d59ed33-bb7b-4154-9809-73744ffbc56c',
    '6f8eb0fc-91ba-4541-a4de-ee42b30127ee',
    'b58bdf5d-d691-4f4a-b3bd-2ceb6ae70607',
    'be6522cc-111a-49a1-9675-c617051f38ef',
  ],
  NZ: [
    '7fad8319-f86f-4c34-b22c-1b890c559d16',
    'b31d535b-25ea-41d2-8817-3b3ecfceabad',
    'e1cee9f5-330f-4069-9322-b7e67c37b4a3',
    'f9dd21ad-86a5-4b8e-979b-644e4457ac46',
  ],
  PE: ['d3ed7813-52c4-494d-8aeb-46c51a77d595'],
  PT: [
    '0e9fa8e8-0e63-481c-891f-f16e64315c72',
    '1dd539ec-13b1-4620-9406-2983ea412b76',
    '20520b57-971a-4e59-a821-043105b5522b',
    '48c74faa-8007-4800-a50b-65a03a3f0e22',
    'a509af09-b45c-4466-8084-0cd1340cb1cb',
    'b4a4de12-6786-49e7-ac0a-c3063e5f66b7',
    'd094e4ca-4795-42d0-8b4a-dc67cfffea46',
    'ef4311eb-e121-41b8-8537-4c766e768e00',
  ],
  RO: [
    '17407ab6-3157-4103-993c-439e77bafc87',
    'b17a8480-1225-4851-9eea-55964bf4f7e1',
    'f1c8204e-227c-48f0-b0d6-384570f20ac8',
  ],
  SI: [
    '09cfe000-1320-4da0-a68f-4b25a15bcbfa',
    '256935ee-be27-4b5c-82f8-fa1c3ad91e32',
    '6376ca1a-2bd4-453c-942d-d45cb2cd902d',
  ],
  TN: ['7b3ad134-cf81-4b2e-a7b5-658ad08b9bb2'],
  TR: ['ae3240f2-54d1-4fcf-8f3b-dd0e1afc9844'],
  ZA: [
    '32cb881a-164b-4bd2-8fd8-d71778887a01',
    'ebc5f3f6-7dc8-4522-8d20-bd3464154a72',
  ],
};

export class FixAbroadListingCountries1791500000000 implements MigrationInterface {
  name = 'FixAbroadListingCountries1791500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [country, ids] of Object.entries(COUNTRY_BY_PROPERTY)) {
      await queryRunner.query(
        `UPDATE "properties" SET "country" = $1
         WHERE "id" = ANY($2::uuid[]) AND ("country" IS NULL OR "country" = 'US')`,
        [country, ids],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [country, ids] of Object.entries(COUNTRY_BY_PROPERTY)) {
      await queryRunner.query(
        `UPDATE "properties" SET "country" = 'US'
         WHERE "id" = ANY($2::uuid[]) AND "country" = $1`,
        [country, ids],
      );
    }
  }
}
