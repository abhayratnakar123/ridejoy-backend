import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, QueryFailedError, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { BusinessHost } from '../../modules/business-host/entities/business-host.entity';
import { BusinessProfile } from '../../modules/business-profile/entities/business-profile.entity';
import { Property } from '../../modules/properties/entities/property.entity';
import { PasswordResetToken } from '../../modules/auth/entities/password-reset-token.entity';
import { EmailService } from '../../services/email/email.service';
import { hostInviteTemplate } from '../../services/email/templates/email-templates';
import { PasswordUtil } from '../../utils/password.util';
import { sha256 } from '../../utils/hash.util';
import { generateRandomToken } from '../../utils/tokens.util';
import { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import {
  AdminUpdateHostProfileDto,
  CreateHostDto,
  UpsertHostBusinessDto,
} from './dto/admin-hosts.dto';

/** Longer than a self-service reset (30 min): the host didn't ask for this email. */
export const INVITE_TTL_HOURS = 72;

const PROFILE_FIELDS = [
  'firstName',
  'lastName',
  'preferredName',
  'profilePhotoUrl',
  'hostType',
  'hostHeadline',
  'hostAbout',
  'addressStreet1',
  'addressStreet2',
  'addressCity',
  'addressState',
  'addressZipcode',
  'addressLatitude',
  'addressLongitude',
] as const;

const BUSINESS_FIELDS = [
  'businessName',
  'businessPhone',
  'businessEmail',
  'businessAddressStreet1',
  'businessAddressStreet2',
  'businessAddressCity',
  'businessAddressState',
  'businessAddressZipcode',
  'representativeName',
  'representativeTitle',
  'representativeEmail',
  'representativePhone',
  'businessLicenseNumber',
] as const;

/**
 * Admin-side host accounts: create a host without the self-service OTP signup,
 * edit their profile and business details, and email them a link to take the
 * account over. Every write lands in the admin audit log.
 */
@Injectable()
export class AdminHostsService {
  private readonly bcryptCost: number;
  private readonly appUrl: string;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(UserRole)
    private readonly userRoles: Repository<UserRole>,
    @InjectRepository(BusinessHost)
    private readonly businessHosts: Repository<BusinessHost>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfiles: Repository<BusinessProfile>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(PasswordResetToken)
    private readonly resetTokens: Repository<PasswordResetToken>,
    private readonly email: EmailService,
    private readonly audit: AuditLogService,
    config: ConfigService,
  ) {
    this.bcryptCost = Number(config.get('BCRYPT_COST')) || 12;
    // Same base as AuthService's reset emails, so the invite lands on the same
    // `/reset-password/confirm` page.
    this.appUrl =
      config.get<string>('FRONTEND_URL') || 'http://192.168.18.69:4000';
  }

  async create(
    dto: CreateHostDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<{ id: string; invited: boolean }> {
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone?.trim() || null;
    await this.assertEmailFree(email);
    if (phone) await this.assertPhoneFree(phone);

    const hostRole = await this.requireHostRole();

    // Nobody knows this password. The host sets a real one through the invite;
    // until then the account can't be signed in to.
    const passwordHash = await PasswordUtil.hashPassword(
      generateRandomToken(32),
      this.bcryptCost,
    );

    let saved: User;
    try {
      saved = await this.users.save(
        this.users.create({
          email,
          phone,
          passwordHash,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          hostType: dto.hostType,
          hostSince: new Date(),
          userRoles: [this.userRoles.create({ role: hostRole })],
        }),
      );
    } catch (e) {
      // The pre-checks race with a concurrent signup; the unique index decides.
      if (
        e instanceof QueryFailedError &&
        (e as { code?: string }).code === '23505'
      ) {
        throw new ConflictException(
          'A user with this email or phone already exists.',
        );
      }
      throw e;
    }

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.create',
      targetType: 'user',
      targetId: saved.id,
      payload: {
        email,
        hostType: dto.hostType,
        sendInvite: Boolean(dto.sendInvite),
      },
      ipAddress: ipAddress ?? undefined,
    });

    if (dto.sendInvite) {
      await this.invite(saved.id, admin, ipAddress);
    }
    return { id: saved.id, invited: Boolean(dto.sendInvite) };
  }

  async detail(id: string) {
    const user = await this.users.findOne({
      where: { id },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!user) throw new NotFoundException('Host not found');

    const [business, insurance, statusCounts] = await Promise.all([
      this.businessHosts.findOne({ where: { userId: id } }),
      this.businessProfiles.findOne({
        where: { userId: id },
        select: ['id', 'insuranceVerificationStatus'],
      }),
      this.properties
        .createQueryBuilder('p')
        .select('p.status', 'status')
        .addSelect('COUNT(*)::int', 'count')
        .where('p.owner_id = :id', { id })
        .groupBy('p.status')
        .getRawMany<{ status: string; count: number }>(),
    ]);

    const roles = (user.userRoles ?? [])
      .map((ur) => ur.role?.name)
      .filter((n): n is string => Boolean(n));

    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      firstName: user.firstName,
      lastName: user.lastName,
      preferredName: user.preferredName,
      profilePhotoUrl: user.profilePhotoUrl,
      hostType: user.hostType,
      hostHeadline: user.hostHeadline,
      hostAbout: user.hostAbout,
      hostSince: user.hostSince,
      addressStreet1: user.addressStreet1,
      addressStreet2: user.addressStreet2,
      addressCity: user.addressCity,
      addressState: user.addressState,
      addressZipcode: user.addressZipcode,
      addressLatitude: user.addressLatitude,
      addressLongitude: user.addressLongitude,
      roles,
      isHost: roles.includes('host'),
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
      idVerified: user.idVerified,
      insuranceStatus: insurance?.insuranceVerificationStatus ?? null,
      suspended: user.suspended,
      createdAt: user.createdAt,
      business: business
        ? Object.fromEntries(
            BUSINESS_FIELDS.map((k) => [k, business[k] ?? null]),
          )
        : null,
      propertyCounts: Object.fromEntries(
        statusCounts.map((r) => [r.status, r.count]),
      ),
    };
  }

  async updateProfile(
    id: string,
    dto: AdminUpdateHostProfileDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const user = await this.requireUser(id);

    const patch: Partial<User> = {};
    for (const key of PROFILE_FIELDS) {
      if (dto[key] !== undefined)
        (patch as Record<string, unknown>)[key] = dto[key];
    }
    if (dto.phone !== undefined) {
      const phone = dto.phone?.trim() || null;
      if (phone && phone !== user.phone) await this.assertPhoneFree(phone, id);
      patch.phone = phone;
      // A new number hasn't been proven reachable; verifying it again goes
      // through AdminHostPhoneService (a code the host reads back).
      if (phone !== user.phone) patch.phoneVerified = false;
    }
    if (!user.hostSince) patch.hostSince = new Date();

    if (Object.keys(patch).length > 0) await this.users.update(id, patch);
    await this.ensureHostRole(id);

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.update_profile',
      targetType: 'user',
      targetId: id,
      payload: { fields: Object.keys(patch) },
      ipAddress: ipAddress ?? undefined,
    });
    return this.detail(id);
  }

  async upsertBusiness(
    id: string,
    dto: UpsertHostBusinessDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const user = await this.requireUser(id);

    const fields = Object.fromEntries(
      BUSINESS_FIELDS.map((k) => [k, dto[k] ?? null]),
    ) as Partial<BusinessHost>;

    let business = await this.businessHosts.findOne({ where: { userId: id } });
    if (business) {
      await this.businessHosts.update({ userId: id }, fields);
    } else {
      // Legal-acceptance columns stay null on purpose: an admin can't accept
      // the host agreement on the host's behalf.
      business = await this.businessHosts.save(
        this.businessHosts.create({ userId: id, ...fields }),
      );
    }

    // Properties the host already has were created without a business, so the
    // business's co-hosts couldn't see them. Attach them now.
    await this.properties.update(
      { ownerId: id, businessId: IsNull() },
      { businessId: business.id },
    );

    if (user.hostType !== 'business' && user.hostType !== 'non_profit') {
      await this.users.update(id, { hostType: 'business' });
    }
    await this.ensureHostRole(id);

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.upsert_business',
      targetType: 'user',
      targetId: id,
      payload: { businessId: business.id },
      ipAddress: ipAddress ?? undefined,
    });
    return this.detail(id);
  }

  /**
   * Emails a set-password link. It is a password-reset token under the hood, so
   * the host redeems it on the existing reset page, and redeeming it also
   * verifies their email (see AuthService.resetPasswordEmail).
   */
  async invite(
    id: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<{ sentTo: string; expiresAt: Date }> {
    const user = await this.requireUser(id);
    if (!user.email) {
      throw new BadRequestException(
        'This host has no email address to send an invite to.',
      );
    }
    if (user.suspended) {
      throw new BadRequestException(
        'This account is suspended. Reinstate it before inviting.',
      );
    }

    const token = generateRandomToken(32);
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000);
    await this.resetTokens.save(
      this.resetTokens.create({
        userId: id,
        tokenHash: sha256(token),
        expiresAt,
      }),
    );

    const inviteUrl = `${this.appUrl}/reset-password/confirm?token=${token}`;
    await this.email.sendEmail(
      user.email,
      "You're invited to host on RideJoy",
      hostInviteTemplate(inviteUrl, user.firstName),
    );

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.invite',
      targetType: 'user',
      targetId: id,
      payload: { email: user.email },
      ipAddress: ipAddress ?? undefined,
    });
    return { sentTo: user.email, expiresAt };
  }

  async requireUser(id: string): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Host not found');
    return user;
  }

  private async requireHostRole(): Promise<Role> {
    const role = await this.roles.findOne({ where: { name: 'host' } });
    if (!role)
      throw new InternalServerErrorException('The host role is not seeded.');
    return role;
  }

  private async ensureHostRole(userId: string): Promise<void> {
    const role = await this.requireHostRole();
    const existing = await this.userRoles.findOne({
      where: { userId, roleId: role.id },
    });
    if (!existing) {
      await this.userRoles.save(
        this.userRoles.create({ userId, roleId: role.id }),
      );
    }
  }

  /** Case-insensitive, and counts soft-deleted accounts: the unique index does. */
  private async assertEmailFree(email: string): Promise<void> {
    const taken = await this.users
      .createQueryBuilder('u')
      .withDeleted()
      .where('LOWER(u.email) = :email', { email })
      .getCount();
    if (taken > 0) {
      throw new ConflictException(
        'A user with this email already exists. Open them from Users and use "Manage hosting" instead.',
      );
    }
  }

  async assertPhoneFree(phone: string, exceptUserId?: string): Promise<void> {
    const qb = this.users
      .createQueryBuilder('u')
      .withDeleted()
      .where('u.phone = :phone', { phone });
    if (exceptUserId) qb.andWhere('u.id != :exceptUserId', { exceptUserId });
    if ((await qb.getCount()) > 0) {
      throw new ConflictException(
        'Another user already has this phone number.',
      );
    }
  }
}
