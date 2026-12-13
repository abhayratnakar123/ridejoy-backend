import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Referral } from '../users/entities/referral.entity';
import { ReferralPartner } from './entities/referral-partner.entity';
import { ReferralCodeService } from './referral-code.service';
import { ReferralsService } from './referrals.service';

/**
 * Mock-backed: this covers resolution/precedence and the error contract, none
 * of which needs a database. The DB-level guarantees these lean on (the UNIQUE
 * on referred_user_id, the one-referrer CHECK) are exercised by the migration,
 * not here.
 */
describe('ReferralsService', () => {
  const USER_ID = '00000000-0000-0000-0000-0000000000a1';
  const REFERRER_ID = '00000000-0000-0000-0000-0000000000b2';
  const PARTNER_ID = '00000000-0000-0000-0000-0000000000c3';

  let users: jest.Mocked<Partial<Repository<User>>>;
  let referrals: jest.Mocked<Partial<Repository<Referral>>>;
  let partners: jest.Mocked<Partial<Repository<ReferralPartner>>>;
  let codeService: jest.Mocked<Partial<ReferralCodeService>>;
  let dataSource: Partial<DataSource>;
  let service: ReferralsService;

  // Stands in for the locked-read + update inside ensureMyCode.
  let lockedUser: Partial<User> | null;
  let updated: Record<string, unknown> | null;

  type MockManager = { findOne: jest.Mock; update: jest.Mock };

  const makeManager = (): MockManager => ({
    findOne: jest.fn(() => Promise.resolve(lockedUser)),
    update: jest.fn(
      (_e: unknown, _id: string, patch: Record<string, unknown>) => {
        updated = patch;
        return Promise.resolve();
      },
    ),
  });

  /** Runs the callback against a fake EntityManager, as dataSource.transaction would. */
  const runTx = (cb: (m: MockManager) => Promise<unknown>): Promise<unknown> =>
    cb(makeManager());

  beforeEach(() => {
    lockedUser = null;
    updated = null;

    users = { findOne: jest.fn().mockResolvedValue(null) };
    partners = { findOne: jest.fn().mockResolvedValue(null) };
    referrals = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn(
        (x: unknown) => x,
      ) as unknown as Repository<Referral>['create'],
      insert: jest.fn().mockResolvedValue({}),
    };
    codeService = {
      generateUniqueCode: jest.fn().mockResolvedValue('NEWCODE1'),
    };

    dataSource = {
      transaction: jest.fn(runTx) as unknown as DataSource['transaction'],
    };

    service = new ReferralsService(
      users as Repository<User>,
      referrals as Repository<Referral>,
      partners as Repository<ReferralPartner>,
      codeService as ReferralCodeService,
      dataSource as DataSource,
    );
  });

  describe('validateCode', () => {
    it('resolves a user code, uppercasing and trimming the input', async () => {
      (users.findOne as jest.Mock).mockResolvedValue({
        id: REFERRER_ID,
        firstName: 'Riya',
        lastName: 'Sharma',
      });

      await expect(service.validateCode('  ab7k2pqr ')).resolves.toEqual({
        valid: true,
        referrerName: 'Riya S.',
        referrerType: 'user',
      });
      expect(users.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { referralCode: 'AB7K2PQR' } }),
      );
    });

    it('falls back to partners when no user owns the code', async () => {
      (partners.findOne as jest.Mock).mockResolvedValue({
        id: PARTNER_ID,
        name: 'Trailhead Media',
      });

      await expect(service.validateCode('PARTNER1')).resolves.toEqual({
        valid: true,
        referrerName: 'Trailhead Media',
        referrerType: 'partner',
      });
    });

    it('reports unknown and empty codes as invalid rather than throwing', async () => {
      await expect(service.validateCode('NOPE')).resolves.toEqual({
        valid: false,
        referrerName: null,
        referrerType: null,
      });
      await expect(service.validateCode(undefined)).resolves.toEqual({
        valid: false,
        referrerName: null,
        referrerType: null,
      });
    });
  });

  describe('applyCode', () => {
    it('records the edge against a user referrer', async () => {
      (users.findOne as jest.Mock).mockResolvedValue({
        id: REFERRER_ID,
        firstName: 'Riya',
        lastName: 'Sharma',
      });

      const res = await service.applyCode(USER_ID, 'ab7k2pqr');

      expect(res).toMatchObject({
        code: 'AB7K2PQR',
        referrerName: 'Riya S.',
        referrerType: 'user',
      });
      expect(referrals.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          referrerUserId: REFERRER_ID,
          referrerPartnerId: null,
          referredUserId: USER_ID,
          codeUsed: 'AB7K2PQR',
        }),
      );
    });

    it('404s an unknown code', async () => {
      await expect(service.applyCode(USER_ID, 'NOPE')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(referrals.insert).not.toHaveBeenCalled();
    });

    it('400s a self-referral', async () => {
      (users.findOne as jest.Mock).mockResolvedValue({
        id: USER_ID,
        firstName: 'Self',
        lastName: null,
      });

      await expect(
        service.applyCode(USER_ID, 'SELFCODE'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(referrals.insert).not.toHaveBeenCalled();
    });

    it('409s when the account was already referred', async () => {
      (referrals.findOne as jest.Mock).mockResolvedValue({
        id: 'x',
        codeUsed: 'OLDCODE1',
      });

      await expect(
        service.applyCode(USER_ID, 'AB7K2PQR'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(referrals.insert).not.toHaveBeenCalled();
    });

    it('409s when a concurrent apply wins the unique constraint', async () => {
      (users.findOne as jest.Mock).mockResolvedValue({
        id: REFERRER_ID,
        firstName: 'Riya',
        lastName: 'Sharma',
      });
      (referrals.insert as jest.Mock).mockRejectedValue({ code: '23505' });

      await expect(
        service.applyCode(USER_ID, 'AB7K2PQR'),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('ensureMyCode', () => {
    it('returns the existing code without minting a new one', async () => {
      lockedUser = { id: USER_ID, referralCode: 'MINE1234' };

      await expect(service.ensureMyCode(USER_ID)).resolves.toEqual({
        code: 'MINE1234',
        created: false,
      });
      expect(codeService.generateUniqueCode).not.toHaveBeenCalled();
      expect(updated).toBeNull();
    });

    it('mints and persists a code when the user has none', async () => {
      lockedUser = { id: USER_ID, referralCode: null };

      await expect(service.ensureMyCode(USER_ID)).resolves.toEqual({
        code: 'NEWCODE1',
        created: true,
      });
      expect(updated).toEqual({ referralCode: 'NEWCODE1' });
    });

    it('404s an unknown user', async () => {
      lockedUser = null;

      await expect(service.ensureMyCode(USER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('retries with a fresh code when the chosen one was just claimed', async () => {
      lockedUser = { id: USER_ID, referralCode: null };
      (dataSource.transaction as jest.Mock)
        .mockRejectedValueOnce({ code: '23505' })
        .mockImplementationOnce(runTx);

      await expect(service.ensureMyCode(USER_ID)).resolves.toEqual({
        code: 'NEWCODE1',
        created: true,
      });
      expect(dataSource.transaction).toHaveBeenCalledTimes(2);
    });
  });
});
