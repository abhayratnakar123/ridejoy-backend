import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { FormsService } from '../../modules/forms/forms.service';
import type { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import type { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminQuestionnaireService } from './admin-questionnaire.service';

const HOST_ID = '00000000-0000-0000-0000-0000000000h1';
const FORM_ID = 'form-1';
const ADMIN = {
  sub: '00000000-0000-0000-0000-00000000ad01',
} as AdminJwtPayload;

interface SaveCall {
  formId: string;
  answers: Record<string, unknown>;
  currentStep: number;
  businessId?: string;
}

interface AuditEntry {
  action: string;
  payload: Record<string, unknown>;
}

/** Every call's arguments, typed for the assertions that follow. */
function calls<T extends unknown[]>(mock: jest.Mock): T[] {
  return mock.mock.calls as T[];
}

describe('AdminQuestionnaireService', () => {
  let users: { findOne: jest.Mock };
  let businessHosts: { findOne: jest.Mock };
  let forms: {
    saveDraftSubmission: jest.Mock;
    completeSubmission: jest.Mock;
  };
  let audit: { write: jest.Mock };
  let service: AdminQuestionnaireService;

  const hostWithRoles = (...names: string[]) => ({
    id: HOST_ID,
    userRoles: names.map((name) => ({ role: { name } })),
  });

  beforeEach(() => {
    users = { findOne: jest.fn().mockResolvedValue(hostWithRoles('host')) };
    businessHosts = { findOne: jest.fn().mockResolvedValue({ id: 'biz-1' }) };
    forms = {
      saveDraftSubmission: jest.fn().mockResolvedValue({}),
      completeSubmission: jest.fn().mockResolvedValue({ status: 'completed' }),
    };
    audit = { write: jest.fn().mockResolvedValue(undefined) };

    service = new AdminQuestionnaireService(
      users as never,
      businessHosts as never,
      forms as unknown as FormsService,
      {} as CloudinaryService,
      audit as unknown as AuditLogService,
    );
  });

  describe('save', () => {
    it('saves each step separately, in ascending order, as the host and with their business', async () => {
      const result = await service.save(
        HOST_ID,
        {
          formId: FORM_ID,
          steps: [
            { currentStep: 3, answers: { horse_accommodations: ['stalls'] } },
            { currentStep: 1, answers: { do_at_your_place: ['overnight'] } },
          ],
        },
        ADMIN,
        null,
      );

      const saves = calls<[string, SaveCall]>(forms.saveDraftSubmission);
      expect(saves.map(([userId]) => userId)).toEqual([HOST_ID, HOST_ID]);
      expect(saves.map(([, dto]) => dto.currentStep)).toEqual([1, 3]);
      expect(saves[0][1]).toEqual({
        formId: FORM_ID,
        answers: { do_at_your_place: ['overnight'] },
        currentStep: 1,
        businessId: 'biz-1',
      });
      expect(result).toEqual({ savedThrough: 3 });

      const [[entry]] = calls<[AuditEntry]>(audit.write);
      expect(entry.action).toBe('admin.host.questionnaire.save');
      expect(entry.payload).toEqual({
        formId: FORM_ID,
        steps: [1, 3],
        fields: ['do_at_your_place', 'horse_accommodations'],
      });
    });

    it('omits businessId when the host has no business yet', async () => {
      businessHosts.findOne.mockResolvedValue(null);
      await service.save(
        HOST_ID,
        { formId: FORM_ID, steps: [{ currentStep: 1, answers: {} }] },
        ADMIN,
        null,
      );
      const [[, dto]] = calls<[string, SaveCall]>(forms.saveDraftSubmission);
      expect(dto).not.toHaveProperty('businessId');
    });

    it('stops at the first failed step and still audits what did save', async () => {
      forms.saveDraftSubmission
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new Error('db down'));

      await expect(
        service.save(
          HOST_ID,
          {
            formId: FORM_ID,
            steps: [
              { currentStep: 1, answers: { a: 1 } },
              { currentStep: 2, answers: { b: 2 } },
              { currentStep: 3, answers: { c: 3 } },
            ],
          },
          ADMIN,
          null,
        ),
      ).rejects.toThrow('db down');

      expect(forms.saveDraftSubmission).toHaveBeenCalledTimes(2);
      const [[entry]] = calls<[AuditEntry]>(audit.write);
      expect(entry.payload).toMatchObject({ steps: [1], failedAtStep: 2 });
    });

    it('refuses a user who is not a host, before saving anything', async () => {
      users.findOne.mockResolvedValue(hostWithRoles('traveler'));
      await expect(
        service.save(
          HOST_ID,
          { formId: FORM_ID, steps: [{ currentStep: 1, answers: {} }] },
          ADMIN,
          null,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(forms.saveDraftSubmission).not.toHaveBeenCalled();
    });

    it('404s an unknown user', async () => {
      users.findOne.mockResolvedValue(null);
      await expect(
        service.save(
          HOST_ID,
          { formId: FORM_ID, steps: [{ currentStep: 1, answers: {} }] },
          ADMIN,
          null,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it('complete runs the host completion for that host and audits it', async () => {
    await expect(
      service.complete(HOST_ID, FORM_ID, ADMIN, null),
    ).resolves.toEqual({
      status: 'completed',
    });
    expect(forms.completeSubmission).toHaveBeenCalledWith(HOST_ID, FORM_ID);
    const [[entry]] = calls<[AuditEntry]>(audit.write);
    expect(entry.action).toBe('admin.host.questionnaire.complete');
  });

  describe('upload', () => {
    it('requires a file', async () => {
      await expect(service.upload(undefined)).rejects.toThrow(
        'File is required',
      );
    });

    it('caps images at 10 MB, like the host upload', async () => {
      await expect(
        service.upload({
          mimetype: 'image/jpeg',
          size: 10 * 1024 * 1024 + 1,
          buffer: Buffer.from(''),
        } as Express.Multer.File),
      ).rejects.toThrow('10 MB');
    });
  });
});
