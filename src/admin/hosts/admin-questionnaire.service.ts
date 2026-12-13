import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { BusinessHost } from '../../modules/business-host/entities/business-host.entity';
import { FormsService } from '../../modules/forms/forms.service';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { SaveQuestionnaireDto } from './dto/admin-questionnaire.dto';

/** The host onboarding questionnaire is the published `business` CMS form. */
const PROFILE_TYPE = 'business';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Lets an admin answer a host's onboarding questionnaire for them.
 *
 * Every write goes through FormsService with the host's user id, the same calls
 * `forms/submission/save` and `forms/submission/complete` make for a signed-in
 * host — so the app reads admin-entered answers exactly like its own, and
 * completing still maps them into the business profile.
 */
@Injectable()
export class AdminQuestionnaireService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(BusinessHost)
    private readonly businessHosts: Repository<BusinessHost>,
    private readonly forms: FormsService,
    private readonly cloudinary: CloudinaryService,
    private readonly audit: AuditLogService,
  ) {}

  async get(hostId: string) {
    await this.requireHost(hostId);
    const [liveForm, mine, businessId] = await Promise.all([
      this.forms.getLiveForm(PROFILE_TYPE),
      this.forms.getMySubmission(hostId, PROFILE_TYPE),
      this.businessIdFor(hostId),
    ]);
    const submission = mine.submission;
    return {
      formId: liveForm.id,
      liveForm,
      answers: (submission?.answers as Record<string, unknown> | null) ?? {},
      currentStep: submission ? submission.currentStep : null,
      status: submission ? submission.status : null,
      businessId,
    };
  }

  /**
   * One `saveDraftSubmission` per CMS step, in ascending order — never merged
   * into one write. The app resumes from `currentStep`, so skipping step
   * numbers would land the host on the wrong screen, and stopping at the first
   * failure leaves `currentStep` at the last step that really saved.
   */
  async save(
    hostId: string,
    dto: SaveQuestionnaireDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<{ savedThrough: number }> {
    await this.requireHost(hostId);
    // The host flow attaches the business on every save; without it the
    // submission is orphaned from the business entity.
    const businessId = await this.businessIdFor(hostId);
    const ordered = [...dto.steps].sort(
      (a, b) => a.currentStep - b.currentStep,
    );

    const saved: number[] = [];
    try {
      for (const step of ordered) {
        await this.forms.saveDraftSubmission(hostId, {
          formId: dto.formId,
          answers: step.answers,
          currentStep: step.currentStep,
          ...(businessId ? { businessId } : {}),
        });
        saved.push(step.currentStep);
      }
    } finally {
      if (saved.length > 0) {
        await this.audit.write({
          adminUserId: admin.sub,
          action: 'admin.host.questionnaire.save',
          targetType: 'user',
          targetId: hostId,
          payload: {
            formId: dto.formId,
            steps: saved,
            fields: ordered
              .slice(0, saved.length)
              .flatMap((s) => Object.keys(s.answers)),
            ...(saved.length < ordered.length
              ? { failedAtStep: ordered[saved.length].currentStep }
              : {}),
          },
          ipAddress: ipAddress ?? undefined,
        });
      }
    }
    return { savedThrough: saved[saved.length - 1] };
  }

  /** Validates required answers and maps them into the business profile. */
  async complete(
    hostId: string,
    formId: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<{ status: string }> {
    await this.requireHost(hostId);
    const submission = await this.forms.completeSubmission(hostId, formId);
    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.questionnaire.complete',
      targetType: 'user',
      targetId: hostId,
      payload: { formId },
      ipAddress: ipAddress ?? undefined,
    });
    return { status: submission.status };
  }

  /** Same rules as the host's `forms/upload/single`: any format, images up to 10 MB. */
  async upload(
    file: Express.Multer.File | undefined,
  ): Promise<{ url: string }> {
    if (!file) throw new BadRequestException('File is required');
    if (file.mimetype.startsWith('image/') && file.size > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Images must be 10 MB or less.');
    }
    const uploaded = await this.cloudinary.uploadImage(
      file.buffer,
      'ridejoy/forms',
      {
        resourceType: 'auto',
      },
    );
    return { url: uploaded.secureUrl || uploaded.url };
  }

  private async requireHost(hostId: string): Promise<void> {
    const user = await this.users.findOne({
      where: { id: hostId },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!user) throw new NotFoundException('Host not found');
    if (!user.userRoles?.some((ur) => ur.role?.name === 'host')) {
      throw new BadRequestException(
        'Save a host profile for this user before answering the questionnaire.',
      );
    }
  }

  private async businessIdFor(hostId: string): Promise<string | null> {
    const business = await this.businessHosts.findOne({
      where: { userId: hostId },
      select: ['id'],
    });
    return business?.id ?? null;
  }
}
