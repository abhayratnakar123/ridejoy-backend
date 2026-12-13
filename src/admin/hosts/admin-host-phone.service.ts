import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomInt, timingSafeEqual } from 'crypto';
import { DataSource, IsNull, MoreThan, Not, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { OtpCode } from '../../modules/auth/entities/otp-code.entity';
import { TwilioService } from '../../services/twilio/twilio.service';
import { sha256 } from '../../utils/hash.util';
import { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminHostsService } from './admin-hosts.service';

const PURPOSE = 'admin_phone_verification';
const CODE_TTL_MS = 10 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export interface HostPhoneCodeSent {
  phone: string;
  expiresAt: Date;
  /** When the admin may ask for another code. */
  resendAvailableAt: Date;
  /** Echoed outside production only, like `auth/verify-phone/send`. */
  otp: string | null;
}

/**
 * Verifies an existing host's phone from the admin console: the admin sends a
 * code to the number, the host reads it back (usually on a call), the admin
 * enters it, and the number is saved as verified.
 *
 * The public `auth/verify-phone/*` pair can't do this — it rejects numbers that
 * already belong to an account and only issues a pre-registration token.
 *
 * Codes live in `otp_codes` keyed by (host, purpose). Every timestamp this
 * service compares is written from JS (`createdAt` included): the shared DB
 * stamps `DEFAULT now()` in UTC while Node writes local wall time, so mixing
 * the two would skew expiry and the rate limits by the zone offset.
 */
@Injectable()
export class AdminHostPhoneService {
  private readonly logger = new Logger(AdminHostPhoneService.name);

  constructor(
    @InjectRepository(OtpCode) private readonly codes: Repository<OtpCode>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hosts: AdminHostsService,
    private readonly twilio: TwilioService,
    private readonly audit: AuditLogService,
  ) {}

  async send(
    hostId: string,
    phone: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<HostPhoneCodeSent> {
    await this.hosts.requireUser(hostId);
    await this.hosts.assertPhoneFree(phone, hostId);

    const now = Date.now();
    const recent = await this.codes.find({
      where: {
        userId: hostId,
        purpose: PURPOSE,
        createdAt: MoreThan(new Date(now - 60 * 60_000)),
      },
      order: { createdAt: 'DESC' },
    });
    const last = recent[0];
    if (last && last.createdAt.getTime() > now - RESEND_COOLDOWN_MS) {
      const wait = Math.ceil(
        (last.createdAt.getTime() + RESEND_COOLDOWN_MS - now) / 1000,
      );
      throw new HttpException(
        `A code was just sent. You can send another in ${wait}s.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (recent.length >= MAX_SENDS_PER_HOUR) {
      throw new HttpException(
        'Too many codes sent to this host in the last hour. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Only the newest code is ever valid. Retire the rest rather than delete
    // them: the rows are the send history the limits above count.
    await this.codes.update(
      { userId: hostId, purpose: PURPOSE, consumedAt: IsNull() },
      { consumedAt: new Date(now) },
    );

    const code = randomInt(100_000, 1_000_000).toString();
    const row = await this.codes.save(
      this.codes.create({
        userId: hostId,
        phone,
        codeHash: sha256(code),
        purpose: PURPOSE,
        createdAt: new Date(now),
        expiresAt: new Date(now + CODE_TTL_MS),
        attempts: 0,
      }),
    );

    try {
      await this.twilio.sendOtp(
        phone,
        code,
        `Your RideJoy verification code is ${code}. Share it only with the RideJoy team member setting up your account.`,
      );
    } catch (error) {
      await this.codes.update(row.id, { consumedAt: new Date() });
      this.logger.error(
        `Admin phone code SMS to ${phone} failed`,
        error as Error,
      );
      throw new ServiceUnavailableException(
        "Couldn't send the SMS. Check the number and try again.",
      );
    }

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.phone_code_sent',
      targetType: 'user',
      targetId: hostId,
      payload: { phone },
      ipAddress: ipAddress ?? undefined,
    });

    return {
      phone,
      expiresAt: row.expiresAt,
      resendAvailableAt: new Date(now + RESEND_COOLDOWN_MS),
      otp: process.env.NODE_ENV === 'production' ? null : code,
    };
  }

  async confirm(
    hostId: string,
    phone: string,
    code: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<{ phone: string; phoneVerified: true }> {
    const user = await this.hosts.requireUser(hostId);

    const row = await this.codes.findOne({
      where: { userId: hostId, purpose: PURPOSE, consumedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!row) {
      throw new BadRequestException(
        'No active code for this host. Send a new one.',
      );
    }
    if (row.phone !== phone) {
      throw new BadRequestException(
        'The latest code was sent to a different number. Send a new code to this one.',
      );
    }
    if (row.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('That code has expired. Send a new one.');
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      await this.codes.update(row.id, { consumedAt: new Date() });
      throw new BadRequestException(
        'Too many wrong attempts. Send a new code.',
      );
    }

    if (!this.matches(code, row.codeHash)) {
      // Count every wrong guess — the limit is what makes 6 digits enough.
      await this.codes.increment({ id: row.id }, 'attempts', 1);
      const left = MAX_ATTEMPTS - (row.attempts + 1);
      if (left <= 0) {
        await this.codes.update(row.id, { consumedAt: new Date() });
        throw new BadRequestException(
          'Too many wrong attempts. Send a new code.',
        );
      }
      throw new BadRequestException(
        `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.`,
      );
    }

    await this.dataSource.transaction(async (mgr) => {
      // Consume first, conditionally, so two confirms racing on one code can't
      // both succeed.
      const consumed = await mgr.update(
        OtpCode,
        { id: row.id, consumedAt: IsNull() },
        { consumedAt: new Date() },
      );
      if (!consumed.affected) {
        throw new BadRequestException(
          'That code was already used. Send a new one.',
        );
      }
      // The number may have been claimed since the code went out.
      const taken = await mgr.getRepository(User).count({
        where: { phone, id: Not(hostId) },
        withDeleted: true,
      });
      if (taken > 0) {
        throw new ConflictException(
          'Another user already has this phone number.',
        );
      }
      await mgr.update(User, hostId, { phone, phoneVerified: true });
    });

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.host.phone_verified',
      targetType: 'user',
      targetId: hostId,
      payload: {
        phone,
        previousPhone: user.phone,
        previousPhoneVerified: user.phoneVerified,
      },
      ipAddress: ipAddress ?? undefined,
    });

    return { phone, phoneVerified: true };
  }

  private matches(code: string, hash: string): boolean {
    const a = Buffer.from(sha256(code), 'hex');
    const b = Buffer.from(hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
