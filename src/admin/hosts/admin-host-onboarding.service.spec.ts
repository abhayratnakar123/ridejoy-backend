import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { HostProfileService } from '../../modules/host-profile/host-profile.service';
import type { BusinessHostService } from '../../modules/business-host/business-host.service';
import type { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminHostOnboardingService } from './admin-host-onboarding.service';

// `file-type` ships as ESM only, which jest's CommonJS runtime can't load.
jest.mock('file-type', () => ({
  fileTypeFromBuffer: jest.fn().mockResolvedValue({ mime: 'image/jpeg' }),
}));

const HOST_ID = '00000000-0000-0000-0000-0000000000h1';
const ADMIN = {
  sub: '00000000-0000-0000-0000-00000000ad01',
} as AdminJwtPayload;

interface AuditEntry {
  action: string;
  targetId: string;
  payload: Record<string, unknown>;
}

function calls<T extends unknown[]>(mock: jest.Mock): T[] {
  return mock.mock.calls as T[];
}

describe('AdminHostOnboardingService', () => {
  let users: { findOne: jest.Mock };
  let hostProfiles: { updateHostProfile: jest.Mock; uploadIdDocs: jest.Mock };
  let businessHosts: {
    submitBusinessProfile: jest.Mock;
    getBusinessProfile: jest.Mock;
  };
  let audit: { write: jest.Mock };
  let service: AdminHostOnboardingService;

  beforeEach(() => {
    users = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: HOST_ID, email: 'h@example.com' }),
    };
    hostProfiles = {
      updateHostProfile: jest.fn().mockResolvedValue({ id: HOST_ID }),
      uploadIdDocs: jest.fn().mockResolvedValue({ ok: true }),
    };
    businessHosts = {
      submitBusinessProfile: jest.fn().mockResolvedValue({ id: 'biz-1' }),
      getBusinessProfile: jest.fn().mockResolvedValue(null),
    };
    audit = { write: jest.fn().mockResolvedValue(undefined) };
    service = new AdminHostOnboardingService(
      users as never,
      hostProfiles as unknown as HostProfileService,
      businessHosts as unknown as BusinessHostService,
      audit as unknown as AuditLogService,
    );
  });

  it('saves the profile through the host service, as the host, without roles', async () => {
    await service.updateProfile(
      HOST_ID,
      { firstName: 'Ada', roles: ['admin'] },
      ADMIN,
      null,
    );

    const [[userId, patch]] = calls<[string, Record<string, unknown>]>(
      hostProfiles.updateHostProfile,
    );
    expect(userId).toBe(HOST_ID);
    expect(patch).toEqual({ firstName: 'Ada' });
    const [[entry]] = calls<[AuditEntry]>(audit.write);
    expect(entry.action).toBe('admin.host.onboarding.profile');
    expect(entry.targetId).toBe(HOST_ID);
  });

  it('never accepts legal terms on the host’s behalf', async () => {
    await service.submitBusiness(
      HOST_ID,
      {
        businessName: 'Ranch',
        termsVersion: 'v1',
        privacyVersion: 'v1',
        hostAgreementVersion: 'v1',
      } as never,
      ADMIN,
      null,
    );

    const [[, body]] = calls<[string, Record<string, unknown>]>(
      businessHosts.submitBusinessProfile,
    );
    expect(body).toEqual({ businessName: 'Ranch' });
  });

  it('keeps the ID number out of the audit log', async () => {
    await service.uploadIdDocs(
      HOST_ID,
      { buffer: Buffer.from('a'), size: 1 },
      { buffer: Buffer.from('b'), size: 1 },
      { idNumber: 'D1234567', idType: 'passport' },
      ADMIN,
      null,
    );

    const [[entry]] = calls<[AuditEntry]>(audit.write);
    expect(entry.payload).toEqual({ idType: 'passport' });
    expect(JSON.stringify(entry)).not.toContain('D1234567');
  });

  it('rejects ID files over 5 MB before calling the host service', async () => {
    await expect(
      service.uploadIdDocs(
        HOST_ID,
        { buffer: Buffer.from('a'), size: 6 * 1024 * 1024 },
        undefined,
        {},
        ADMIN,
        null,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(hostProfiles.uploadIdDocs).not.toHaveBeenCalled();
  });

  it('404s for an unknown host and writes nothing', async () => {
    users.findOne.mockResolvedValue(null);
    await expect(
      service.updateProfile(HOST_ID, { firstName: 'Ada' }, ADMIN, null),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(hostProfiles.updateHostProfile).not.toHaveBeenCalled();
    expect(audit.write).not.toHaveBeenCalled();
  });
});
