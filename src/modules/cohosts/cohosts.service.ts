import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '../../services/email/email.service';
import { cohostInvitationTemplate } from '../../services/email/templates/email-templates';
import { InviteCoHostDto } from './dto/invite-cohost.dto';
import { AcceptCoHostDto } from './dto/accept-cohost.dto';
import { CoHostResponseDto } from './dto/cohost-response.dto';
import { MyCoHostStatusDto } from './dto/my-cohost-status.dto';
import { CoHost } from './entities/co-host.entity';
import { BusinessHost } from '../business-host/entities/business-host.entity';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';

@Injectable()
export class CoHostsService {
  private readonly logger = new Logger(CoHostsService.name);
  private readonly frontendUrl: string;

  constructor(
    @InjectRepository(CoHost) private readonly coHostRepo: Repository<CoHost>,
    @InjectRepository(BusinessHost)
    private readonly businessHostRepo: Repository<BusinessHost>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Role) private readonly roleRepo: Repository<Role>,
    @InjectRepository(UserRole) private readonly userRoleRepo: Repository<UserRole>,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {
    this.frontendUrl =
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
  }

  async inviteCoHost(
    userId: string,
    dto: InviteCoHostDto,
  ): Promise<{ success: boolean; message: string }> {
    const business = await this.businessHostRepo.findOne({
      where: { id: dto.businessId },
    });

    if (!business) {
      throw new NotFoundException('Business not found');
    }

    if (business.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to invite co-hosts to this business',
      );
    }

    // Prevent inviting the same email when they already have PENDING or ACCEPTED status
    const existingForEmail = await this.coHostRepo.findOne({
      where: [
        { businessId: dto.businessId, inviteEmail: dto.email, status: 'PENDING' },
        { businessId: dto.businessId, inviteEmail: dto.email, status: 'ACCEPTED' },
      ],
    });

    if (existingForEmail) {
      const msg =
        existingForEmail.status === 'ACCEPTED'
          ? 'This person is already an active co-host for this business'
          : 'A pending invitation already exists for this email';
      throw new ConflictException(msg);
    }

    const existingUser = await this.userRepo.findOne({
      where: { email: dto.email },
      select: ['id', 'email'],
    });

    const token = this.generateToken();

    const newCoHost = this.coHostRepo.create({
      businessId: dto.businessId,
      primaryHostId: userId,
      inviteEmail: dto.email,
      coHostUserId: existingUser?.id || null,
      roleLabel: dto.roleLabel || 'Co-Host',
      token,
      status: 'PENDING',
    });

    await this.coHostRepo.save(newCoHost);

    const acceptUrl = `${this.frontendUrl}/cohost/accept?token=${token}`;
    await this.sendInvitationEmail(dto.email, acceptUrl, business.businessName);

    this.logger.log(
      `Co-host invitation sent to ${dto.email} for business ${dto.businessId}`,
    );

    return { success: true, message: 'Invitation sent successfully' };
  }

  async acceptCoHost(
    userId: string,
    userEmail: string,
    dto: AcceptCoHostDto,
  ): Promise<{ success: boolean }> {
    const invitation = await this.coHostRepo.findOne({
      where: { token: dto.token },
      relations: ['business'],
    });

    if (!invitation) {
      throw new BadRequestException('Invalid invitation token');
    }

    if (invitation.status === 'EXPIRED') {
      throw new BadRequestException(
        'This invitation has expired and can no longer be accepted',
      );
    }

    if (invitation.status !== 'PENDING') {
      throw new BadRequestException(
        'This invitation has already been processed',
      );
    }

    if (userEmail !== invitation.inviteEmail) {
      throw new ForbiddenException(
        'This invitation was sent to a different email address',
      );
    }

    if (invitation.coHostUserId && invitation.coHostUserId !== userId) {
      throw new ForbiddenException(
        'This invitation was already linked to a different account',
      );
    }

    await this.coHostRepo.update(invitation.id, {
      coHostUserId: userId,
      status: 'ACCEPTED',
      acceptedAt: new Date(),
    });

    // Assign co-host role if not already present
    const coHostRole = await this.roleRepo.findOne({ where: { name: 'co-host' } });
    if (coHostRole) {
      const alreadyHasRole = await this.userRoleRepo.findOne({
        where: { userId, roleId: coHostRole.id },
      });
      if (!alreadyHasRole) {
        await this.userRoleRepo.save(
          this.userRoleRepo.create({ userId, roleId: coHostRole.id }),
        );
      }
    }

    this.logger.log(
      `Co-host invitation accepted by ${userEmail} for business ${invitation.businessId}`,
    );

    return { success: true };
  }

  async cancelInvite(
    userId: string,
    coHostId: string,
  ): Promise<{ success: boolean; message: string }> {
    const invitation = await this.coHostRepo.findOne({
      where: { id: coHostId },
      relations: ['business'],
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (invitation.business.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to cancel this invitation',
      );
    }

    if (invitation.status === 'ACCEPTED') {
      throw new BadRequestException(
        'This invitation has already been accepted — revoke the co-host instead',
      );
    }

    // Hard delete so the invite is gone entirely and the same email can be
    // invited again cleanly.
    await this.coHostRepo.delete(invitation.id);

    this.logger.log(
      `Co-host invitation ${coHostId} cancelled and removed by host ${userId}`,
    );

    return { success: true, message: 'Invitation cancelled and removed' };
  }

  /**
   * Resend a still-pending invitation: mints a fresh token (invalidating any
   * earlier link) and re-sends the email. Use this instead of re-inviting the
   * same email, which is rejected while a pending invite exists.
   */
  async resendInvite(
    userId: string,
    coHostId: string,
  ): Promise<{ success: boolean; message: string }> {
    const invitation = await this.coHostRepo.findOne({
      where: { id: coHostId },
      relations: ['business'],
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (invitation.business.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to resend this invitation',
      );
    }

    if (invitation.status === 'ACCEPTED') {
      throw new BadRequestException(
        'This person is already an active co-host for this business',
      );
    }

    if (invitation.status !== 'PENDING') {
      throw new BadRequestException('Only pending invitations can be resent');
    }

    const token = this.generateToken();
    await this.coHostRepo.update(invitation.id, { token });

    const acceptUrl = `${this.frontendUrl}/cohost/accept?token=${token}`;
    await this.sendInvitationEmail(
      invitation.inviteEmail,
      acceptUrl,
      invitation.business.businessName,
    );

    this.logger.log(`Co-host invitation ${coHostId} resent by host ${userId}`);

    return { success: true, message: 'Invitation resent successfully' };
  }

  async revokeCoHost(
    userId: string,
    coHostId: string,
  ): Promise<{ success: boolean; message: string }> {
    const coHost = await this.coHostRepo.findOne({
      where: { id: coHostId },
      relations: ['business'],
    });

    if (!coHost) {
      throw new NotFoundException('Co-host record not found');
    }

    if (coHost.business.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to revoke this co-host',
      );
    }

    const formerCoHostUserId = coHost.coHostUserId;

    // Hard delete: remove the record entirely so it disappears from both the
    // business co-host list and the user's my-status list, and a fresh invite
    // to the same email works cleanly.
    await this.coHostRepo.delete(coHost.id);

    // The accept flow grants a `co-host` role; with the record gone there's no
    // ACCEPTED row left to gate access, so strip the role unless the user still
    // co-hosts another business. Best-effort — never fail the revoke over it.
    if (formerCoHostUserId) {
      try {
        await this.removeCoHostRoleIfOrphaned(formerCoHostUserId);
      } catch (err) {
        this.logger.warn(
          `Revoked co-host ${coHostId} but failed to clean up co-host role for ${formerCoHostUserId}: ${
            (err as Error).message
          }`,
        );
      }
    }

    this.logger.log(
      `Co-host ${coHostId} revoked and removed by user ${userId}`,
    );

    return { success: true, message: 'Co-host access revoked and removed' };
  }

  /**
   * Removes the `co-host` role from a user once they hold no remaining ACCEPTED
   * co-host records, so a fully-revoked user doesn't keep role-based access.
   */
  private async removeCoHostRoleIfOrphaned(userId: string): Promise<void> {
    const stillActive = await this.coHostRepo.count({
      where: { coHostUserId: userId, status: 'ACCEPTED' },
    });
    if (stillActive > 0) return;

    const coHostRole = await this.roleRepo.findOne({
      where: { name: 'co-host' },
    });
    if (!coHostRole) return;
    await this.userRoleRepo.delete({ userId, roleId: coHostRole.id });
  }

  async getCoHosts(
    userId: string,
    businessId: string,
  ): Promise<CoHostResponseDto[]> {
    const business = await this.businessHostRepo.findOne({
      where: { id: businessId },
    });

    if (!business) {
      throw new NotFoundException('Business not found');
    }

    if (business.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to view co-hosts for this business',
      );
    }

    const coHosts = await this.coHostRepo.find({
      where: { businessId },
      order: { createdAt: 'DESC' },
    });

    return coHosts.map((c) => this.toResponseDto(c));
  }

  async getMyCoHostStatus(userId: string): Promise<MyCoHostStatusDto[]> {
    const coHosts = await this.coHostRepo.find({
      where: { coHostUserId: userId },
      relations: ['business'],
      order: { createdAt: 'DESC' },
    });

    return coHosts.map((c) => ({
      id: c.id,
      businessId: c.businessId,
      businessName: c.business?.businessName ?? null,
      status: c.status,
      roleLabel: c.roleLabel,
      invitedAt: c.invitedAt.toISOString(),
      acceptedAt: c.acceptedAt?.toISOString() ?? null,
      revokedAt: c.revokedAt?.toISOString() ?? null,
    }));
  }

  /**
   * Returns the accepted co-host User records for a primary host (property
   * owner). Used to CC co-hosts on every booking notification the host gets
   * (new booking, confirmation, cancellation, decline) — co-hosts mirror the
   * host's email/SMS. Co-hosts whose account link is missing are skipped.
   */
  async getActiveCoHostUsers(primaryHostId: string): Promise<User[]> {
    const coHosts = await this.coHostRepo.find({
      where: { primaryHostId, status: 'ACCEPTED' },
      relations: ['coHostUser'],
    });
    return coHosts
      .map((c) => c.coHostUser)
      .filter((u): u is User => !!u);
  }

  /**
   * Returns the ids of primary hosts the given user actively co-hosts for.
   * Used to widen a co-host's view to include the host's bookings/stats.
   */
  async getManagedHostIds(userId: string): Promise<string[]> {
    const coHosts = await this.coHostRepo.find({
      where: { coHostUserId: userId, status: 'ACCEPTED' },
      select: ['primaryHostId'],
    });
    return [...new Set(coHosts.map((c) => c.primaryHostId))];
  }

  /**
   * True when `userId` is an accepted co-host of `primaryHostId`. Used to let a
   * co-host approve/decline/cancel that host's bookings.
   */
  async isActiveCoHostOf(userId: string, primaryHostId: string): Promise<boolean> {
    const count = await this.coHostRepo.count({
      where: { coHostUserId: userId, primaryHostId, status: 'ACCEPTED' },
    });
    return count > 0;
  }

  async getCoHostedBusiness(userId: string): Promise<BusinessHost | null> {
    const coHost = await this.coHostRepo.findOne({
      where: { coHostUserId: userId, status: 'ACCEPTED' },
      relations: ['business'],
    });

    return coHost?.business ?? null;
  }

  async checkCoHostAccess(
    userId: string,
    businessId: string,
  ): Promise<{ hasAccess: boolean; isRevoked: boolean }> {
    const coHost = await this.coHostRepo.findOne({
      where: { businessId, coHostUserId: userId },
    });

    if (!coHost) {
      return { hasAccess: false, isRevoked: false };
    }

    if (coHost.status === 'REVOKED') {
      return { hasAccess: false, isRevoked: true };
    }

    if (coHost.status !== 'ACCEPTED') {
      return { hasAccess: false, isRevoked: false };
    }

    return { hasAccess: true, isRevoked: false };
  }

  async checkInvitationByToken(token: string): Promise<{
    valid: boolean;
    email: string | null;
    userExists: boolean;
    businessName?: string | null;
  }> {
    const invitation = await this.coHostRepo.findOne({
      where: { token },
      relations: ['business'],
    });

    if (!invitation || invitation.status !== 'PENDING') {
      return { valid: false, email: null, userExists: false };
    }

    const existingUser = await this.userRepo.findOne({
      where: { email: invitation.inviteEmail },
      select: ['id'],
    });

    return {
      valid: true,
      email: invitation.inviteEmail,
      userExists: !!existingUser,
      businessName: invitation.business?.businessName,
    };
  }

  private toResponseDto(coHost: CoHost): CoHostResponseDto {
    return {
      id: coHost.id,
      businessId: coHost.businessId,
      primaryHostId: coHost.primaryHostId,
      coHostUserId: coHost.coHostUserId,
      inviteEmail: coHost.inviteEmail,
      roleLabel: coHost.roleLabel,
      status: coHost.status,
      invitedAt: coHost.invitedAt.toISOString(),
      acceptedAt: coHost.acceptedAt?.toISOString() ?? null,
      revokedAt: coHost.revokedAt?.toISOString() ?? null,
    };
  }

  private generateToken(): string {
    return (
      Math.random().toString(36).substring(2, 15) +
      Math.random().toString(36).substring(2, 15) +
      Date.now().toString(36)
    );
  }

  private async sendInvitationEmail(
    email: string,
    acceptUrl: string,
    businessName?: string | null,
  ): Promise<void> {
    await this.emailService.sendEmail(
      email,
      "You're invited as a co-host on RideJoy",
      cohostInvitationTemplate(businessName, acceptUrl),
    );
  }
}
