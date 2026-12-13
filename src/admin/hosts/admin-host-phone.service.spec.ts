import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import type { TwilioService } from '../../services/twilio/twilio.service';
import { sha256 } from '../../utils/hash.util';
import type { AdminHostsService } from './admin-hosts.service';
import { AdminHostPhoneService } from './admin-host-phone.service';

const HOST_ID = '00000000-0000-0000-0000-0000000000h1';
const PHONE = '+15551234567';
const ADMIN = {
  sub: '00000000-0000-0000-0000-00000000ad01',
} as AdminJwtPayload;

interface CodeRow {
  id: string;
  userId: string;
  phone: string;
  codeHash: string;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
  attempts: number;
}

function row(over: Partial<CodeRow> = {}): CodeRow {
  const now = Date.now();
  return {
    id: 'code-1',
    userId: HOST_ID,
    phone: PHONE,
    codeHash: sha256('123456'),
    createdAt: new Date(now - 5 * 60_000),
    expiresAt: new Date(now + 5 * 60_000),
    consumedAt: null,
    attempts: 0,
    ...over,
  };
}

describe('AdminHostPhoneService', () => {
  let codes: {
    find: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    increment: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let mgr: { update: jest.Mock; getRepository: jest.Mock };
  let userCount: jest.Mock;
  let hosts: { requireUser: jest.Mock; assertPhoneFree: jest.Mock };
  let twilio: { sendOtp: jest.Mock };
  let audit: { write: jest.Mock };
  let service: AdminHostPhoneService;

  beforeEach(() => {
    codes = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(row()),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      increment: jest.fn().mockResolvedValue(undefined),
      create: jest.fn((v: Partial<CodeRow>) => v),
      save: jest.fn((v: Partial<CodeRow>) =>
        Promise.resolve({ id: 'new', ...v }),
      ),
    };
    userCount = jest.fn().mockResolvedValue(0);
    mgr = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      getRepository: jest.fn(() => ({ count: userCount })),
    };
    const dataSource = {
      transaction: jest.fn((fn: (m: typeof mgr) => Promise<unknown>) =>
        fn(mgr),
      ),
    };
    hosts = {
      requireUser: jest
        .fn()
        .mockResolvedValue({ id: HOST_ID, phone: null, phoneVerified: false }),
      assertPhoneFree: jest.fn().mockResolvedValue(undefined),
    };
    twilio = { sendOtp: jest.fn().mockResolvedValue(undefined) };
    audit = { write: jest.fn().mockResolvedValue(undefined) };
    service = new AdminHostPhoneService(
      codes as never,
      dataSource as never,
      hosts as unknown as AdminHostsService,
      twilio as unknown as TwilioService,
      audit as unknown as AuditLogService,
    );
  });

  describe('send', () => {
    it('texts a 6-digit code, stores only its hash, and audits without the code', async () => {
      const res = await service.send(HOST_ID, PHONE, ADMIN, null);

      const [to, code, message] = twilio.sendOtp.mock.calls[0] as string[];
      expect(to).toBe(PHONE);
      expect(code).toMatch(/^\d{6}$/);
      expect(message).toContain(code);
      const saved = codes.save.mock.calls[0][0] as CodeRow;
      expect(saved.codeHash).toBe(sha256(code));
      expect(JSON.stringify(saved)).not.toContain(`"${code}"`);
      expect(JSON.stringify(audit.write.mock.calls)).not.toContain(code);
      expect(res.phone).toBe(PHONE);
    });

    it('retires earlier unused codes so only the newest one works', async () => {
      await service.send(HOST_ID, PHONE, ADMIN, null);
      expect(codes.update).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: HOST_ID,
          purpose: 'admin_phone_verification',
        }),
        expect.objectContaining({ consumedAt: expect.any(Date) }),
      );
    });

    it('refuses a second send within 60 seconds', async () => {
      codes.find.mockResolvedValue([
        row({ createdAt: new Date(Date.now() - 10_000) }),
      ]);
      await expect(
        service.send(HOST_ID, PHONE, ADMIN, null),
      ).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
      expect(twilio.sendOtp).not.toHaveBeenCalled();
    });

    it('caps sends at five an hour', async () => {
      codes.find.mockResolvedValue(
        Array.from({ length: 5 }, (_, i) =>
          row({
            id: `c${i}`,
            createdAt: new Date(Date.now() - (i + 2) * 60_000),
          }),
        ),
      );
      await expect(
        service.send(HOST_ID, PHONE, ADMIN, null),
      ).rejects.toBeInstanceOf(HttpException);
      expect(twilio.sendOtp).not.toHaveBeenCalled();
    });

    it('refuses a number another user already has', async () => {
      hosts.assertPhoneFree.mockRejectedValue(new ConflictException('taken'));
      await expect(
        service.send(HOST_ID, PHONE, ADMIN, null),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(twilio.sendOtp).not.toHaveBeenCalled();
    });

    it('voids the code when the SMS fails', async () => {
      twilio.sendOtp.mockRejectedValue(new Error('twilio down'));
      await expect(
        service.send(HOST_ID, PHONE, ADMIN, null),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(codes.update).toHaveBeenLastCalledWith(
        'new',
        expect.objectContaining({ consumedAt: expect.any(Date) }),
      );
      expect(audit.write).not.toHaveBeenCalled();
    });
  });

  describe('confirm', () => {
    it('saves the number as verified and audits the change', async () => {
      const res = await service.confirm(HOST_ID, PHONE, '123456', ADMIN, null);

      expect(res).toEqual({ phone: PHONE, phoneVerified: true });
      expect(mgr.update).toHaveBeenCalledWith(expect.anything(), HOST_ID, {
        phone: PHONE,
        phoneVerified: true,
      });
      expect(audit.write).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'admin.host.phone_verified',
          targetId: HOST_ID,
        }),
      );
    });

    it('counts a wrong code and says how many tries are left', async () => {
      await expect(
        service.confirm(HOST_ID, PHONE, '000000', ADMIN, null),
      ).rejects.toThrow('4 attempts left');
      expect(codes.increment).toHaveBeenCalledWith(
        { id: 'code-1' },
        'attempts',
        1,
      );
      expect(mgr.update).not.toHaveBeenCalled();
    });

    it('burns the code on the fifth wrong guess', async () => {
      codes.findOne.mockResolvedValue(row({ attempts: 4 }));
      await expect(
        service.confirm(HOST_ID, PHONE, '000000', ADMIN, null),
      ).rejects.toThrow('Too many wrong attempts');
      expect(codes.update).toHaveBeenCalledWith(
        'code-1',
        expect.objectContaining({ consumedAt: expect.any(Date) }),
      );
    });

    it('rejects even the right code once attempts are used up', async () => {
      codes.findOne.mockResolvedValue(row({ attempts: 5 }));
      await expect(
        service.confirm(HOST_ID, PHONE, '123456', ADMIN, null),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mgr.update).not.toHaveBeenCalled();
    });

    it('rejects an expired code', async () => {
      codes.findOne.mockResolvedValue(
        row({ expiresAt: new Date(Date.now() - 1000) }),
      );
      await expect(
        service.confirm(HOST_ID, PHONE, '123456', ADMIN, null),
      ).rejects.toThrow('expired');
    });

    it('rejects a code sent to a different number', async () => {
      await expect(
        service.confirm(HOST_ID, '+15550000000', '123456', ADMIN, null),
      ).rejects.toThrow('different number');
    });

    it('rejects when there is no active code', async () => {
      codes.findOne.mockResolvedValue(null);
      await expect(
        service.confirm(HOST_ID, PHONE, '123456', ADMIN, null),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets only one of two racing confirms win', async () => {
      mgr.update.mockResolvedValueOnce({ affected: 0 });
      await expect(
        service.confirm(HOST_ID, PHONE, '123456', ADMIN, null),
      ).rejects.toThrow('already used');
      expect(mgr.update).toHaveBeenCalledTimes(1);
    });

    it('refuses if someone else took the number after the code went out', async () => {
      userCount.mockResolvedValue(1);
      await expect(
        service.confirm(HOST_ID, PHONE, '123456', ADMIN, null),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
