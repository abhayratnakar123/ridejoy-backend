import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Not, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import {
  ContactChangeRequest,
  ContactChangeStage,
  ContactChangeType,
} from './entities/contact-change-request.entity';
import { sha256 } from '../../utils/hash.util';
import { generateOtpCode } from '../../utils/tokens.util';
import { TwilioService } from '../../services/twilio/twilio.service';
import { EmailService } from '../../services/email/email.service';
import { emailOtpTemplate } from '../../services/email/templates/email-templates';
import { ErrorMessages } from '../../common/constants/error-messages.constants';
import {
  ContactChangeStatusDto,
  StartContactChangeDto,
  VerifyContactChangeDto,
} from './dto/change-contact.dto';

/** Minutes a single code stays valid — matches the other OTP flows. */
const CODE_TTL_MINUTES = 10;
/** Minutes the whole two-step request stays resumable. */
const REQUEST_TTL_MINUTES = 30;
const MAX_ATTEMPTS = 5;
const MAX_RESENDS = 5;

/**
 * Changing the email or phone a user registered with.
 *
 * Two codes, in order:
 *   1. to the contact already on the account — proves the request comes from
 *      whoever controls the existing one, not from someone holding an unlocked
 *      phone or a stolen access token;
 *   2. to the new contact — proves it exists and is reachable, so a typo cannot
 *      strand the account on an address nobody owns while flagged verified.
 *
 * Only step 2 writes to `users`. Until then nothing about the account changes,
 * so an abandoned request is inert.
 */
@Injectable()
export class ContactChangeService {
  private readonly logger = new Logger(ContactChangeService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(ContactChangeRequest)
    private readonly requestRepo: Repository<ContactChangeRequest>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly twilio: TwilioService,
    private readonly email: EmailService,
  ) {}

  // ─── Step 1: start ────────────────────────────────────────────────────────

  async start(
    userId: string,
    dto: StartContactChangeDto,
  ): Promise<ContactChangeStatusDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);

    const isEmail = dto.type === ContactChangeType.email;
    const newValue = isEmail ? dto.newEmail : dto.newPhone;
    if (!newValue) {
      throw new BadRequestException(
        isEmail ? 'newEmail is required' : 'newPhone is required',
      );
    }

    const currentValue = isEmail ? user.email : user.phone;
    if (!currentValue) {
      // Nothing to send the first code to, so there is no ownership to prove.
      // Adding a contact for the first time is the verify-email / verify-phone
      // flow's job, not this one.
      throw new BadRequestException(
        isEmail
          ? 'No email on this account yet — add one with /auth/verify-email/send'
          : 'No phone on this account yet — add one with /auth/verify-phone/send',
      );
    }

    if (newValue === currentValue) {
      throw new BadRequestException(
        isEmail
          ? 'That is already your email address'
          : 'That is already your phone number',
      );
    }

    await this.assertNotTaken(dto.type, newValue, userId);

    const code = generateOtpCode();
    const now = new Date();

    const request = await this.dataSource.transaction(async (manager) => {
      // One open request per contact type: starting again replaces whatever was
      // in flight, so a user who mistyped can simply start over.
      await manager.update(
        ContactChangeRequest,
        {
          userId,
          type: dto.type,
          stage: In([
            ContactChangeStage.pending_current,
            ContactChangeStage.pending_new,
          ]),
        },
        { stage: ContactChangeStage.cancelled },
      );

      return manager.save(
        manager.create(ContactChangeRequest, {
          userId,
          type: dto.type,
          stage: ContactChangeStage.pending_current,
          newValue,
          currentValue,
          codeHash: sha256(code),
          codeExpiresAt: this.minutesFrom(now, CODE_TTL_MINUTES),
          expiresAt: this.minutesFrom(now, REQUEST_TTL_MINUTES),
          attempts: 0,
          resendCount: 0,
        }),
      );
    });

    await this.deliver(dto.type, currentValue, code, 'current');
    this.logger.log(
      `Contact change ${request.id} started (${dto.type}) for user ${userId}`,
    );

    return this.toStatus(request, code);
  }

  // ─── Step 2: prove the old contact ────────────────────────────────────────

  async verifyCurrent(
    userId: string,
    dto: VerifyContactChangeDto,
  ): Promise<ContactChangeStatusDto> {
    const request = await this.loadOpen(
      userId,
      dto.requestId,
      ContactChangeStage.pending_current,
    );
    await this.assertCodeMatches(request, dto.code);

    // The account's contact may have moved since step 1 (another device, an
    // admin edit); the proof we just took was for the old destination.
    const user = await this.userRepo.findOne({ where: { id: userId } });
    const live =
      request.type === ContactChangeType.email ? user?.email : user?.phone;
    if (live !== request.currentValue) {
      await this.requestRepo.update(
        { id: request.id },
        { stage: ContactChangeStage.cancelled },
      );
      throw new ConflictException(
        'Your account contact changed while this request was open. Start again.',
      );
    }

    // Re-check before spending an SMS on a value someone else just claimed.
    await this.assertNotTaken(request.type, request.newValue, userId);

    const code = generateOtpCode();
    const now = new Date();

    await this.requestRepo.update(
      { id: request.id },
      {
        stage: ContactChangeStage.pending_new,
        currentVerifiedAt: now,
        codeHash: sha256(code),
        codeExpiresAt: this.minutesFrom(now, CODE_TTL_MINUTES),
        // Fresh stage, fresh attempt budget.
        attempts: 0,
      },
    );

    await this.deliver(request.type, request.newValue, code, 'new');
    this.logger.log(
      `Contact change ${request.id}: current ${request.type} verified`,
    );

    const updated = await this.requestRepo.findOneOrFail({
      where: { id: request.id },
    });
    return this.toStatus(updated, code);
  }

  // ─── Step 3: prove the new contact, then commit ───────────────────────────

  async verifyNew(
    userId: string,
    dto: VerifyContactChangeDto,
  ): Promise<{
    type: ContactChangeType;
    email: string | null;
    phone: string | null;
    emailVerified: boolean;
    phoneVerified: boolean;
  }> {
    const request = await this.loadOpen(
      userId,
      dto.requestId,
      ContactChangeStage.pending_new,
    );
    await this.assertCodeMatches(request, dto.code);

    const isEmail = request.type === ContactChangeType.email;

    const user = await this.dataSource.transaction(async (manager) => {
      /*
       * Lock the row for the same reason refresh-token rotation does: two
       * requests committing at once (one for email, one for phone) would each
       * read a stale user, and the second save would undo the first.
       */
      const locked = await manager
        .createQueryBuilder(User, 'user')
        .setLock('pessimistic_write')
        .where('user.id = :id', { id: userId })
        .getOne();
      if (!locked) {
        throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
      }

      // Last look: users.email and users.phone are UNIQUE, and the window
      // between step 1 and here is minutes wide.
      const taken = await manager.findOne(User, {
        where: isEmail
          ? { email: request.newValue, id: Not(userId) }
          : { phone: request.newValue, id: Not(userId) },
        select: ['id'],
      });
      if (taken) {
        await manager.update(
          ContactChangeRequest,
          { id: request.id },
          { stage: ContactChangeStage.cancelled },
        );
        throw new ConflictException(
          isEmail
            ? ErrorMessages.AUTH_EMAIL_ALREADY_EXISTS
            : ErrorMessages.AUTH_PHONE_ALREADY_EXISTS,
        );
      }

      if (isEmail) {
        locked.email = request.newValue;
        locked.emailVerified = true;
      } else {
        locked.phone = request.newValue;
        locked.phoneVerified = true;
      }
      const saved = await manager.save(locked);

      await manager.update(
        ContactChangeRequest,
        { id: request.id },
        {
          stage: ContactChangeStage.completed,
          completedAt: new Date(),
          // The code is spent; don't leave a usable hash behind.
          codeHash: '',
        },
      );

      return saved;
    });

    this.logger.log(
      `Contact change ${request.id} completed: user ${userId} ${request.type} updated`,
    );

    return {
      type: request.type,
      email: user.email,
      phone: user.phone,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
    };
  }

  // ─── Resend / inspect / cancel ────────────────────────────────────────────

  async resend(
    userId: string,
    requestId: string,
  ): Promise<ContactChangeStatusDto> {
    const request = await this.loadOpen(userId, requestId);
    if (request.resendCount >= MAX_RESENDS) {
      throw new BadRequestException(
        'Resend limit reached for this request. Start again.',
      );
    }

    const code = generateOtpCode();
    const now = new Date();
    const destination =
      request.stage === ContactChangeStage.pending_current
        ? request.currentValue
        : request.newValue;

    await this.requestRepo.update(
      { id: request.id },
      {
        codeHash: sha256(code),
        codeExpiresAt: this.minutesFrom(now, CODE_TTL_MINUTES),
        resendCount: request.resendCount + 1,
        // A resend supersedes the old code, so its attempt budget resets too.
        attempts: 0,
      },
    );

    await this.deliver(
      request.type,
      destination,
      code,
      request.stage === ContactChangeStage.pending_current ? 'current' : 'new',
    );

    const updated = await this.requestRepo.findOneOrFail({
      where: { id: request.id },
    });
    return this.toStatus(updated, code);
  }

  /** Open requests, so the app can resume a flow it navigated away from. */
  async listActive(userId: string): Promise<ContactChangeStatusDto[]> {
    const rows = await this.requestRepo.find({
      where: {
        userId,
        stage: In([
          ContactChangeStage.pending_current,
          ContactChangeStage.pending_new,
        ]),
      },
      order: { createdAt: 'DESC' },
    });
    return rows
      .filter((r) => r.expiresAt > new Date())
      .map((r) => this.toStatus(r, null));
  }

  async cancel(userId: string, requestId: string): Promise<{ id: string }> {
    const request = await this.loadOpen(userId, requestId);
    await this.requestRepo.update(
      { id: request.id },
      { stage: ContactChangeStage.cancelled },
    );
    return { id: request.id };
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  private minutesFrom(from: Date, minutes: number): Date {
    return new Date(from.getTime() + minutes * 60_000);
  }

  private async assertNotTaken(
    type: ContactChangeType,
    value: string,
    userId: string,
  ): Promise<void> {
    const existing = await this.userRepo.findOne({
      where:
        type === ContactChangeType.email
          ? { email: value, id: Not(userId) }
          : { phone: value, id: Not(userId) },
      select: ['id'],
    });
    if (existing) {
      throw new ConflictException(
        type === ContactChangeType.email
          ? ErrorMessages.AUTH_EMAIL_ALREADY_EXISTS
          : ErrorMessages.AUTH_PHONE_ALREADY_EXISTS,
      );
    }
  }

  private async loadOpen(
    userId: string,
    requestId: string,
    expectedStage?: ContactChangeStage,
  ): Promise<ContactChangeRequest> {
    const request = await this.requestRepo.findOne({
      where: { id: requestId, userId },
    });
    if (!request) throw new NotFoundException('Change request not found');

    if (
      request.stage === ContactChangeStage.completed ||
      request.stage === ContactChangeStage.cancelled
    ) {
      throw new BadRequestException('This change request is already closed');
    }
    if (request.expiresAt < new Date()) {
      throw new BadRequestException(
        'This change request expired. Start again.',
      );
    }
    if (expectedStage && request.stage !== expectedStage) {
      throw new BadRequestException(
        expectedStage === ContactChangeStage.pending_current
          ? 'The code sent to your current contact has already been verified'
          : 'Verify the code sent to your current contact first',
      );
    }
    return request;
  }

  /** A wrong code costs an attempt; five wrong codes close the stage. */
  private async assertCodeMatches(
    request: ContactChangeRequest,
    code: string,
  ): Promise<void> {
    if (request.attempts >= MAX_ATTEMPTS) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_TOO_MANY_ATTEMPTS);
    }
    if (request.codeExpiresAt < new Date()) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_EXPIRED);
    }
    if (!request.codeHash || request.codeHash !== sha256(code)) {
      await this.requestRepo.increment({ id: request.id }, 'attempts', 1);
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_OTP);
    }
  }

  private async deliver(
    type: ContactChangeType,
    destination: string,
    code: string,
    stage: 'current' | 'new',
  ): Promise<void> {
    if (type === ContactChangeType.phone) {
      await this.twilio.sendOtp(destination, code);
      return;
    }
    await this.email.sendEmail(
      destination,
      stage === 'current'
        ? 'Confirm it is you — RideJoy email change'
        : 'Verify your new RideJoy email address',
      emailOtpTemplate(code),
    );
  }

  private toStatus(
    request: ContactChangeRequest,
    code: string | null,
  ): ContactChangeStatusDto {
    const isEmail = request.type === ContactChangeType.email;
    const destination =
      request.stage === ContactChangeStage.pending_current
        ? request.currentValue
        : request.newValue;

    return {
      requestId: request.id,
      type: request.type,
      stage: request.stage,
      sentTo: isEmail ? maskEmail(destination) : maskPhone(destination),
      newValue: isEmail
        ? maskEmail(request.newValue)
        : maskPhone(request.newValue),
      codeExpiresAt: request.codeExpiresAt,
      expiresAt: request.expiresAt,
      resendsRemaining: Math.max(0, MAX_RESENDS - request.resendCount),
      // Dev/testing convenience, exactly as /auth/verify-phone/send does it.
      code: process.env.NODE_ENV === 'production' ? null : code,
    };
  }
}

/** `alice@example.com` → `a•••e@example.com` */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '•••';
  if (local.length <= 2) return `${local[0] ?? '•'}•••@${domain}`;
  return `${local[0]}•••${local[local.length - 1]}@${domain}`;
}

/** `+14155550123` → `+1•••••0123` */
export function maskPhone(phone: string): string {
  if (phone.length <= 4) return '•••';
  const tail = phone.slice(-4);
  const head = phone.startsWith('+') ? phone.slice(0, 2) : phone.slice(0, 1);
  return `${head}•••••${tail}`;
}
