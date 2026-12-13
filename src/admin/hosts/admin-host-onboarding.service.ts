import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { fileTypeFromBuffer } from 'file-type';
import { User } from '../../users/entities/user.entity';
import { HostProfileService } from '../../modules/host-profile/host-profile.service';
import { UpdateHostProfileDto } from '../../modules/host-profile/dto/update-host-profile.dto';
import { BusinessHostService } from '../../modules/business-host/business-host.service';
import { SubmitBusinessHostDto } from '../../modules/business-host/dto/submit-business-host.dto';
import { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';

const MAX_ID_DOC_BYTES = 5 * 1024 * 1024;

interface UploadedIdDoc {
  buffer: Buffer;
  size: number;
}

/**
 * Lets an admin take a host through the same profile steps the host does:
 * personal details, mailing address, business details and ID documents.
 *
 * Every write runs the host's own service with the host's user id — the exact
 * code behind `PATCH hosts/profile`, `POST business-host/profile` and
 * `POST hosts/profile/id-docs` — so admin-entered data is stored exactly as the
 * app would store it. Each write also lands in the admin audit log.
 */
@Injectable()
export class AdminHostOnboardingService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly hostProfiles: HostProfileService,
    private readonly businessHosts: BusinessHostService,
    private readonly audit: AuditLogService,
  ) {}

  /** What the host's onboarding pages read: `auth/me` user fields + business profile. */
  async get(hostId: string) {
    const user = await this.requireUser(hostId);
    const business = await this.businessHosts.getBusinessProfile(hostId);
    return {
      profile: {
        id: user.id,
        email: user.email ?? '',
        phone: user.phone ?? '',
        firstName: user.firstName,
        lastName: user.lastName,
        preferredName: user.preferredName,
        profilePhotoUrl: user.profilePhotoUrl,
        addressStreet1: user.addressStreet1,
        addressStreet2: user.addressStreet2,
        addressCity: user.addressCity,
        addressState: user.addressState,
        addressZipcode: user.addressZipcode,
        addressLatitude: user.addressLatitude,
        addressLongitude: user.addressLongitude,
        hostType: user.hostType,
        idDocumentFrontUrl: user.idDocumentFrontUrl,
        idDocumentBackUrl: user.idDocumentBackUrl,
        hostProfileCompletedAt: user.hostProfileCompletedAt,
      },
      business,
    };
  }

  async updateProfile(
    hostId: string,
    dto: UpdateHostProfileDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    await this.requireUser(hostId);
    // `roles` is part of the host DTO, but an admin replacing a host's roles from
    // an onboarding step would be a side door around the role tooling.
    const patch: UpdateHostProfileDto = { ...dto };
    delete patch.roles;
    const result = await this.hostProfiles.updateHostProfile(hostId, patch);
    await this.write(
      admin,
      ipAddress,
      'admin.host.onboarding.profile',
      hostId,
      {
        fields: Object.keys(patch),
      },
    );
    return result;
  }

  async submitBusiness(
    hostId: string,
    dto: SubmitBusinessHostDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    await this.requireUser(hostId);
    // Legal acceptance can't be given on the host's behalf; drop it if sent.
    const business: SubmitBusinessHostDto = { ...dto };
    delete business.termsVersion;
    delete business.privacyVersion;
    delete business.hostAgreementVersion;
    const result = await this.businessHosts.submitBusinessProfile(
      hostId,
      business,
    );
    await this.write(
      admin,
      ipAddress,
      'admin.host.onboarding.business',
      hostId,
      {
        businessId: result.id,
      },
    );
    return result;
  }

  async uploadIdDocs(
    hostId: string,
    front: UploadedIdDoc | undefined,
    back: UploadedIdDoc | undefined,
    body: { idNumber?: string; idType?: string },
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    await this.requireUser(hostId);
    if (
      (front?.size ?? 0) > MAX_ID_DOC_BYTES ||
      (back?.size ?? 0) > MAX_ID_DOC_BYTES
    ) {
      throw new BadRequestException('File size exceeds 5MB limit');
    }
    const frontType = front?.buffer
      ? await fileTypeFromBuffer(front.buffer)
      : null;
    const backType = back?.buffer
      ? await fileTypeFromBuffer(back.buffer)
      : null;

    const result = await this.hostProfiles.uploadIdDocs(
      hostId,
      front?.buffer ?? null,
      back?.buffer ?? null,
      frontType?.mime || 'application/octet-stream',
      backType?.mime || 'application/octet-stream',
      body?.idNumber,
      body?.idType,
    );
    // The document number stays out of the audit payload; it's sensitive.
    await this.write(
      admin,
      ipAddress,
      'admin.host.onboarding.id_docs',
      hostId,
      {
        idType: body?.idType ?? null,
      },
    );
    return result;
  }

  private async requireUser(id: string): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Host not found');
    return user;
  }

  private write(
    admin: AdminJwtPayload,
    ipAddress: string | null,
    action: string,
    targetId: string,
    payload: Record<string, unknown>,
  ) {
    return this.audit.write({
      adminUserId: admin.sub,
      action,
      targetType: 'user',
      targetId,
      payload,
      ipAddress: ipAddress ?? undefined,
    });
  }
}
