import { Repository } from 'typeorm';
import * as XLSX from 'xlsx';
import { User } from '../../users/entities/user.entity';
import { Referral } from '../../users/entities/referral.entity';
import { ReferralPartner } from '../../referrals/entities/referral-partner.entity';
import { ReferralCodeService } from '../../referrals/referral-code.service';
import { AdminReferralsService } from './admin-referrals.service';

/**
 * Covers the import's code-assignment rules, which are pure decision logic over
 * mocked repositories. The listing queries are raw SQL and belong in an e2e
 * test against a real database, not here.
 */
/** What importRow may write back to a matched user. */
interface Patch {
  referralCode?: string;
  referralPartnerSince?: Date;
}

describe('AdminReferralsService.importFromFile', () => {
  const USER_ID = '00000000-0000-0000-0000-0000000000a1';
  const PARTNER_ID = '00000000-0000-0000-0000-0000000000b2';

  let users: jest.Mocked<Partial<Repository<User>>>;
  let partners: jest.Mocked<Partial<Repository<ReferralPartner>>>;
  let referrals: jest.Mocked<Partial<Repository<Referral>>>;
  let codeService: jest.Mocked<Partial<ReferralCodeService>>;
  let service: AdminReferralsService;

  /** A one-sheet workbook in a buffer, as multer would hand us. */
  const upload = (rows: Record<string, string>[]): Express.Multer.File => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      'Sheet1',
    );
    const buffer = XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;
    return { buffer } as Express.Multer.File;
  };

  beforeEach(() => {
    users = {
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({}),
    };
    partners = {
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({}),
      insert: jest.fn().mockResolvedValue({}),
    };
    referrals = {};
    codeService = {
      isCodeTaken: jest.fn().mockResolvedValue(false),
      generateUniqueCode: jest.fn().mockResolvedValue('GENCODE1'),
    };

    service = new AdminReferralsService(
      referrals as Repository<Referral>,
      partners as Repository<ReferralPartner>,
      users as Repository<User>,
      codeService as ReferralCodeService,
    );
  });

  it('creates a partner with a generated code when the requested code is taken', async () => {
    (codeService.isCodeTaken as jest.Mock).mockResolvedValue(true);

    const summary = await service.importFromFile(
      upload([
        { name: 'Trailhead Media', email: 'hi@trailhead.co', code: 'TAKEN123' },
      ]),
    );

    // The row must not be dropped — that would leave them with no code at all.
    expect(summary.skipped).toHaveLength(0);
    expect(summary.partnersCreated).toBe(1);
    expect(summary.codesGenerated).toBe(1);
    expect(partners.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'hi@trailhead.co',
        referralCode: 'GENCODE1',
      }),
    );
    expect(summary.warnings).toHaveLength(1);
    expect(summary.warnings[0].row).toBe(2);
    expect(summary.warnings[0].email).toBe('hi@trailhead.co');
    expect(summary.warnings[0].reason).toContain('TAKEN123');
    expect(summary.records[0]).toEqual(
      expect.objectContaining({ code: 'GENCODE1', action: 'created_partner' }),
    );
  });

  it('keeps a matched user’s existing code when the requested code is taken', async () => {
    (users.findOne as jest.Mock).mockResolvedValue({
      id: USER_ID,
      referralCode: 'MINE0001',
      firstName: 'Riya',
      lastName: 'Sharma',
    });
    (codeService.isCodeTaken as jest.Mock).mockResolvedValue(true);

    const summary = await service.importFromFile(
      upload([{ name: 'Riya', email: 'riya@example.com', code: 'TAKEN123' }]),
    );

    expect(summary.skipped).toHaveLength(0);
    expect(summary.usersMatched).toBe(1);
    // Their code is already in circulation; replacing it would break shared links.
    const calls = (users.update as jest.Mock).mock.calls as [string, Patch][];
    expect(calls[0]?.[1].referralCode).toBeUndefined();
    expect(summary.codesGenerated).toBe(0);
    expect(summary.warnings[0].reason).toContain('MINE0001');
    expect(summary.records[0]).toEqual(
      expect.objectContaining({ code: 'MINE0001', action: 'matched_user' }),
    );
  });

  it('assigns the requested code when it is free', async () => {
    (users.findOne as jest.Mock).mockResolvedValue({
      id: USER_ID,
      referralCode: null,
      referralPartnerSince: null,
      firstName: 'Riya',
      lastName: null,
    });

    const summary = await service.importFromFile(
      upload([{ name: 'Riya', email: 'riya@example.com', code: 'WANTED12' }]),
    );

    expect(users.update).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ referralCode: 'WANTED12' }),
    );
    expect(summary.warnings).toHaveLength(0);
    expect(summary.codesGenerated).toBe(0);
  });

  it('marks a matched user as a referral partner on first import', async () => {
    (users.findOne as jest.Mock).mockResolvedValue({
      id: USER_ID,
      referralCode: 'MINE0001',
      referralPartnerSince: null,
      firstName: 'Riya',
      lastName: null,
    });

    await service.importFromFile(
      upload([{ name: 'Riya', email: 'riya@example.com', code: '' }]),
    );

    // Every pre-existing user was backfilled a code by AddReferrals, so the
    // code can't mark someone as a partner — being in the sheet is what does.
    const calls = (users.update as jest.Mock).mock.calls as [string, Patch][];
    const patch = calls[0][1];
    expect(patch.referralPartnerSince).toBeInstanceOf(Date);
    expect(patch.referralCode).toBeUndefined();
  });

  it('does not re-stamp a user who is already a partner', async () => {
    (users.findOne as jest.Mock).mockResolvedValue({
      id: USER_ID,
      referralCode: 'MINE0001',
      referralPartnerSince: new Date('2026-01-01T00:00:00.000Z'),
      firstName: 'Riya',
      lastName: null,
    });

    await service.importFromFile(
      upload([{ name: 'Riya', email: 'riya@example.com', code: '' }]),
    );

    // Nothing to change — an empty patch would make TypeORM throw.
    expect(users.update).not.toHaveBeenCalled();
  });

  it('generates a code for a matched user who has none and asked for none', async () => {
    (users.findOne as jest.Mock).mockResolvedValue({
      id: USER_ID,
      referralCode: null,
      firstName: 'Riya',
      lastName: null,
    });

    const summary = await service.importFromFile(
      upload([{ name: 'Riya', email: 'riya@example.com', code: '' }]),
    );

    expect(users.update).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ referralCode: 'GENCODE1' }),
    );
    expect(summary.codesGenerated).toBe(1);
    expect(summary.warnings).toHaveLength(0);
  });

  it('leaves an existing partner’s code untouched on re-import of the same sheet', async () => {
    (partners.findOne as jest.Mock).mockResolvedValue({
      id: PARTNER_ID,
      name: 'Trailhead Media',
      email: 'hi@trailhead.co',
      referralCode: 'KEEP0001',
    });

    const summary = await service.importFromFile(
      upload([{ name: 'Trailhead Media', email: 'hi@trailhead.co', code: '' }]),
    );

    expect(partners.update).toHaveBeenCalledWith(
      PARTNER_ID,
      expect.objectContaining({ referralCode: 'KEEP0001' }),
    );
    expect(summary.partnersUpdated).toBe(1);
    expect(summary.codesGenerated).toBe(0);
  });

  it('gives the code to the first row and keeps importing when a later row repeats it', async () => {
    // Rows are processed sequentially against the DB, so row 2's uniqueness
    // check has to see what row 1 just wrote. A plain mock can't show that —
    // this registry stands in for the codes column across both tables.
    const taken = new Set<string>();
    let generated = 0;
    (codeService.isCodeTaken as jest.Mock).mockImplementation((code: string) =>
      Promise.resolve(taken.has(code)),
    );
    (codeService.generateUniqueCode as jest.Mock).mockImplementation(() => {
      const code = `GEN0000${++generated}`;
      taken.add(code);
      return Promise.resolve(code);
    });
    (partners.insert as jest.Mock).mockImplementation(
      (row: { referralCode: string }) => {
        taken.add(row.referralCode);
        return Promise.resolve({});
      },
    );

    const summary = await service.importFromFile(
      upload([
        { name: 'First', email: 'first@example.com', code: 'SAME1234' },
        { name: 'Second', email: 'second@example.com', code: 'SAME1234' },
        { name: 'Third', email: 'third@example.com', code: 'OTHER123' },
      ]),
    );

    // Nothing is rejected: all three rows end up importable and referable.
    expect(summary.totalRows).toBe(3);
    expect(summary.skipped).toHaveLength(0);
    expect(summary.partnersCreated).toBe(3);
    expect(summary.records.map((r) => r.code)).toEqual([
      'SAME1234', // first claim wins
      'GEN00001', // duplicate falls back to a generated code
      'OTHER123', // unaffected by the collision above it
    ]);

    // Only the duplicate is reported, and it names the row so the sheet can be fixed.
    expect(summary.warnings).toHaveLength(1);
    expect(summary.warnings[0].row).toBe(3);
    expect(summary.warnings[0].email).toBe('second@example.com');
    expect(summary.warnings[0].reason).toContain('SAME1234');
  });

  it('still skips rows that cannot produce a referrer at all', async () => {
    const summary = await service.importFromFile(
      upload([
        { name: 'No Email', email: '', code: 'ABC12345' },
        {
          name: 'Bad Code',
          email: 'bad@example.com',
          code: 'no-hyphens-allowed',
        },
        { name: 'Dupe', email: 'dupe@example.com', code: '' },
        { name: 'Dupe Again', email: 'dupe@example.com', code: '' },
      ]),
    );

    expect(summary.skipped.map((s) => s.reason)).toEqual([
      'Missing or invalid email',
      'Invalid code (use 3–16 letters/numbers)',
      'Duplicate email in file',
    ]);
    expect(summary.partnersCreated).toBe(1);
  });
});
