import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '../../services/email/email.service';
import { sha256 } from '../../utils/hash.util';
import type { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminHostsService, INVITE_TTL_HOURS } from './admin-hosts.service';

const HOST_ID = '00000000-0000-0000-0000-0000000000h1';
const ADMIN = {
  sub: '00000000-0000-0000-0000-00000000ad01',
} as AdminJwtPayload;
const HOST_ROLE = { id: 'role-host', name: 'host' };

interface SavedUser {
  hostSince: unknown;
  emailVerified?: boolean;
  passwordHash: string;
}

interface StoredToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

/** Arguments of a mock's first call, typed for the assertions that follow. */
function firstCall<T extends unknown[]>(mock: jest.Mock): T {
  return (mock.mock.calls as unknown[][])[0] as T;
}

interface CountQuery {
  withDeleted: jest.Mock;
  where: jest.Mock;
  andWhere: jest.Mock;
  getCount: jest.Mock;
}

/** Chainable stand-in for the `createQueryBuilder` calls behind the uniqueness checks. */
function countQuery(count: number): CountQuery {
  const qb: CountQuery = {
    withDeleted: jest.fn(() => qb),
    where: jest.fn(() => qb),
    andWhere: jest.fn(() => qb),
    getCount: jest.fn().mockResolvedValue(count),
  };
  return qb;
}

describe('AdminHostsService', () => {
  let users: {
    createQueryBuilder: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    findOne: jest.Mock;
  };
  let roles: { findOne: jest.Mock };
  let userRoles: { create: jest.Mock; findOne: jest.Mock; save: jest.Mock };
  let resetTokens: { create: jest.Mock; save: jest.Mock };
  let email: { sendEmail: jest.Mock };
  let audit: { write: jest.Mock };
  let service: AdminHostsService;

  beforeEach(() => {
    users = {
      createQueryBuilder: jest.fn(() => countQuery(0)),
      create: jest.fn((u: unknown) => u),
      save: jest.fn((u: object) => Promise.resolve({ ...u, id: HOST_ID })),
      findOne: jest.fn().mockResolvedValue({
        id: HOST_ID,
        email: 'jane@example.com',
        firstName: 'Jane',
        suspended: false,
      }),
    };
    roles = { findOne: jest.fn().mockResolvedValue(HOST_ROLE) };
    userRoles = {
      create: jest.fn((r: unknown) => r),
      findOne: jest.fn(),
      save: jest.fn(),
    };
    resetTokens = {
      create: jest.fn((t: unknown) => t),
      save: jest.fn((t: unknown) => Promise.resolve(t)),
    };
    email = { sendEmail: jest.fn().mockResolvedValue(undefined) };
    audit = { write: jest.fn().mockResolvedValue(undefined) };

    const config = {
      get: jest.fn((key: string) =>
        key === 'BCRYPT_COST'
          ? 4
          : key === 'FRONTEND_URL'
            ? 'https://ridejoy.test'
            : undefined,
      ),
    } as unknown as ConfigService;

    service = new AdminHostsService(
      users as never,
      roles as never,
      userRoles as never,
      {} as never,
      {} as never,
      {} as never,
      resetTokens as never,
      email as unknown as EmailService,
      audit as unknown as AuditLogService,
      config,
    );
  });

  describe('create', () => {
    const dto = {
      email: '  Jane@Example.com ',
      firstName: ' Jane ',
      lastName: 'Rider',
      hostType: 'individual' as const,
    };

    it('refuses an email that is already registered, before writing anything', async () => {
      users.createQueryBuilder.mockImplementation(() => countQuery(1));

      await expect(service.create(dto, ADMIN, null)).rejects.toThrow(
        ConflictException,
      );
      expect(users.save).not.toHaveBeenCalled();
    });

    it('creates an unverified host with the host role and an unguessable password', async () => {
      const result = await service.create(dto, ADMIN, null);

      expect(result).toEqual({ id: HOST_ID, invited: false });
      const [saved] = firstCall<[SavedUser]>(users.save);
      expect(saved).toMatchObject({
        email: 'jane@example.com',
        firstName: 'Jane',
        hostType: 'individual',
        userRoles: [{ role: HOST_ROLE }],
      });
      expect(saved.hostSince).toBeInstanceOf(Date);
      // Left unverified: the invite link is what proves the address.
      expect(saved.emailVerified).toBeUndefined();
      expect(saved.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(email.sendEmail).not.toHaveBeenCalled();
      expect(audit.write).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'admin.host.create',
          targetId: HOST_ID,
        }),
      );
    });

    it('sends the invite when asked', async () => {
      const result = await service.create(
        { ...dto, sendInvite: true },
        ADMIN,
        null,
      );

      expect(result.invited).toBe(true);
      expect(email.sendEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe('invite', () => {
    it('stores only the hash of the token it emails, valid for the invite window', async () => {
      const before = Date.now();
      await service.invite(HOST_ID, ADMIN, null);

      const [to, subject, html] = firstCall<[string, string, string]>(
        email.sendEmail,
      );
      expect(to).toBe('jane@example.com');
      expect(subject).toMatch(/invited/i);

      const token = /reset-password\/confirm\?token=([\w-]+)/.exec(html)?.[1];
      expect(token).toBeTruthy();
      expect(html).toContain(
        'https://ridejoy.test/reset-password/confirm?token=',
      );

      const [stored] = firstCall<[StoredToken]>(resetTokens.save);
      expect(stored.userId).toBe(HOST_ID);
      expect(stored.tokenHash).toBe(sha256(token!));
      expect(stored.tokenHash).not.toBe(token);

      const ttlMs = stored.expiresAt.getTime() - before;
      expect(ttlMs).toBeGreaterThanOrEqual(INVITE_TTL_HOURS * 3600_000 - 1000);
      expect(ttlMs).toBeLessThanOrEqual(INVITE_TTL_HOURS * 3600_000 + 1000);
    });

    it('refuses a host without an email', async () => {
      users.findOne.mockResolvedValue({
        id: HOST_ID,
        email: null,
        suspended: false,
      });
      await expect(service.invite(HOST_ID, ADMIN, null)).rejects.toThrow(
        BadRequestException,
      );
      expect(resetTokens.save).not.toHaveBeenCalled();
    });

    it('refuses a suspended account', async () => {
      users.findOne.mockResolvedValue({
        id: HOST_ID,
        email: 'a@b.c',
        suspended: true,
      });
      await expect(service.invite(HOST_ID, ADMIN, null)).rejects.toThrow(
        /suspended/,
      );
      expect(email.sendEmail).not.toHaveBeenCalled();
    });
  });
});
