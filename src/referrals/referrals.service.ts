import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Referral } from '../users/entities/referral.entity';
import { ReferralPartner } from './entities/referral-partner.entity';
import { ReferralCodeService } from './referral-code.service';
import {
  ApplyReferralResponseDto,
  MyReferralCodeResponseDto,
  ValidateReferralResponseDto,
} from './dto/referral-response.dto';

/** Postgres unique_violation. */
const UNIQUE_VIOLATION = '23505';

type ReferrerDetail = {
  id: string;
  type: 'user' | 'partner';
  name: string | null;
};

/**
 * The user-facing half of referrals: check a code, claim a code, get your own.
 *
 * Deliberately different from the signup path in auth.service, which swallows
 * every failure so a bad code can never block a registration. Here the code IS
 * the request, so failures are surfaced as real HTTP errors — the client asked
 * about this code specifically and needs to know it didn't work.
 */
@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Referral)
    private readonly referrals: Repository<Referral>,
    @InjectRepository(ReferralPartner)
    private readonly partners: Repository<ReferralPartner>,
    private readonly codeService: ReferralCodeService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Public pre-signup check. Returns `{ valid: false }` rather than a 404 —
   * a client typing into a field wants a boolean, not an exception per
   * keystroke. Only an abbreviated display name is ever returned; this is an
   * unauthenticated endpoint and must not confirm emails or expose ids.
   */
  async validateCode(rawCode?: string): Promise<ValidateReferralResponseDto> {
    const referrer = await this.lookup(rawCode);
    if (!referrer) {
      return { valid: false, referrerName: null, referrerType: null };
    }
    return {
      valid: true,
      referrerName: referrer.name,
      referrerType: referrer.type,
    };
  }

  /**
   * Attribute the caller to the owner of `rawCode`. One referrer per user,
   * forever — enforced by the UNIQUE on referrals.referred_user_id, so a
   * concurrent double-submit surfaces as 409 rather than a second edge.
   */
  async applyCode(
    userId: string,
    rawCode: string,
  ): Promise<ApplyReferralResponseDto> {
    const code = rawCode.trim().toUpperCase();

    const existing = await this.referrals.findOne({
      where: { referredUserId: userId },
      select: { id: true, codeUsed: true },
    });
    if (existing) {
      throw new ConflictException(
        `You have already used a referral code (${existing.codeUsed}). Each account can be referred once.`,
      );
    }

    const referrer = await this.lookup(code);
    if (!referrer) {
      throw new NotFoundException(`Referral code ${code} was not found.`);
    }
    if (referrer.type === 'user' && referrer.id === userId) {
      throw new BadRequestException('You cannot use your own referral code.');
    }

    const referral = this.referrals.create({
      referrerUserId: referrer.type === 'user' ? referrer.id : null,
      referrerPartnerId: referrer.type === 'partner' ? referrer.id : null,
      referredUserId: userId,
      codeUsed: code,
    });

    try {
      await this.referrals.insert(referral);
    } catch (err) {
      if ((err as { code?: string }).code === UNIQUE_VIOLATION) {
        // Lost the race against a concurrent apply for the same user.
        throw new ConflictException(
          'You have already used a referral code. Each account can be referred once.',
        );
      }
      throw err;
    }

    this.logger.log(
      `Referral applied post-signup: ${referrer.type} ${referrer.id} -> ${userId}`,
    );

    return {
      code,
      referrerName: referrer.name,
      referrerType: referrer.type,
      appliedAt: referral.createdAt ?? new Date(),
    };
  }

  /**
   * The caller's own shareable code, minting one on first call. Idempotent, so
   * the client can call it unconditionally on the "invite friends" screen
   * instead of branching on whether a code exists.
   *
   * The row is locked for the read-modify-write because two devices hitting
   * this at once would otherwise mint two codes and the second write would
   * silently overwrite the code the first one already handed to the user.
   */
  async ensureMyCode(userId: string): Promise<MyReferralCodeResponseDto> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.dataSource.transaction(async (manager) => {
          const user = await manager.findOne(User, {
            where: { id: userId },
            select: { id: true, referralCode: true },
            lock: { mode: 'pessimistic_write' },
          });
          if (!user) throw new NotFoundException('User not found.');

          if (user.referralCode) {
            return { code: user.referralCode, created: false };
          }

          const code = await this.codeService.generateUniqueCode();
          await manager.update(User, userId, { referralCode: code });
          return { code, created: true };
        });
      } catch (err) {
        // generateUniqueCode checks-then-writes, so a code claimed in between
        // by another request lands here. Retry with a fresh code.
        if ((err as { code?: string }).code === UNIQUE_VIOLATION) continue;
        throw err;
      }
    }
    throw new ConflictException(
      'Could not allocate a referral code right now. Please try again.',
    );
  }

  /**
   * Resolve a raw code to its owner plus a display name. Users are checked
   * before partners, matching ReferralCodeService.resolveReferrer — the two
   * must agree on precedence or signup and this endpoint could disagree about
   * who a code belongs to.
   */
  private async lookup(
    rawCode?: string | null,
  ): Promise<ReferrerDetail | null> {
    const code = rawCode?.trim().toUpperCase();
    if (!code) return null;

    const user = await this.users.findOne({
      where: { referralCode: code },
      select: { id: true, firstName: true, lastName: true },
    });
    if (user) {
      return { id: user.id, type: 'user', name: displayName(user) };
    }

    const partner = await this.partners.findOne({
      where: { referralCode: code },
      select: { id: true, name: true },
    });
    if (partner) {
      return { id: partner.id, type: 'partner', name: partner.name };
    }

    return null;
  }
}

/** "Riya Sharma" -> "Riya S." — enough to recognise a friend, not to identify a stranger. */
function displayName(
  user: Pick<User, 'firstName' | 'lastName'>,
): string | null {
  const first = user.firstName?.trim() ?? '';
  const lastInitial = user.lastName?.trim().charAt(0) ?? '';
  const name = [first, lastInitial ? `${lastInitial}.` : '']
    .filter(Boolean)
    .join(' ');
  return name || null;
}
