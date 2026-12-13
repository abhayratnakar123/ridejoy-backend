import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Referral } from '../users/entities/referral.entity';
import { ReferralPartner } from './entities/referral-partner.entity';
import { generateReferralCode } from '../utils/tokens.util';

export type ResolvedReferrer =
  | { userId: string; partnerId?: undefined }
  | { partnerId: string; userId?: undefined }
  | null;

/**
 * The single source of truth for referral codes. Codes share one namespace
 * across `users` and `referral_partners`, so generation, uniqueness checks, and
 * resolution all have to look at both tables — which is exactly what this does.
 * Shared by the auth signup flow and the admin bulk-import.
 */
@Injectable()
export class ReferralCodeService {
  private readonly logger = new Logger(ReferralCodeService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(ReferralPartner)
    private readonly partners: Repository<ReferralPartner>,
    @InjectRepository(Referral)
    private readonly referrals: Repository<Referral>,
  ) {}

  /**
   * Is `code` already assigned to any user or partner, ignoring the record
   * identified by `except` (so a record can "keep" its own code on re-import)?
   */
  async isCodeTaken(
    code: string,
    except?: { userId?: string; partnerId?: string },
  ): Promise<boolean> {
    const user = await this.users.findOne({
      where: { referralCode: code },
      select: { id: true },
    });
    if (user && user.id !== except?.userId) return true;

    const partner = await this.partners.findOne({
      where: { referralCode: code },
      select: { id: true },
    });
    if (partner && partner.id !== except?.partnerId) return true;

    return false;
  }

  /** A referral code not currently used by any user or partner. */
  async generateUniqueCode(): Promise<string> {
    for (let attempt = 0; attempt < 7; attempt++) {
      const code = generateReferralCode(attempt < 4 ? 8 : 10);
      if (!(await this.isCodeTaken(code))) return code;
    }
    // Effectively unreachable given the code space; long code as a last resort.
    return generateReferralCode(12);
  }

  /** Map a raw entered code to the referrer it belongs to, or null. */
  async resolveReferrer(rawCode?: string | null): Promise<ResolvedReferrer> {
    const code = rawCode?.trim().toUpperCase();
    if (!code) return null;

    const user = await this.users.findOne({
      where: { referralCode: code },
      select: { id: true },
    });
    if (user) return { userId: user.id };

    const partner = await this.partners.findOne({
      where: { referralCode: code },
      select: { id: true },
    });
    if (partner) return { partnerId: partner.id };

    return null;
  }

  /**
   * Attribute a freshly-registered user to whoever's code they entered. Best
   * effort: an unknown code, a self-referral, or a lost race on the
   * one-referrer-per-user constraint is swallowed — it must never fail signup.
   */
  async recordReferral(
    referredUserId: string,
    rawCode?: string | null,
  ): Promise<void> {
    try {
      const referrer = await this.resolveReferrer(rawCode);
      if (!referrer) return;
      if (referrer.userId === referredUserId) return; // self-referral

      await this.referrals.insert({
        referrerUserId: referrer.userId ?? null,
        referrerPartnerId: referrer.partnerId ?? null,
        referredUserId,
        codeUsed: rawCode!.trim().toUpperCase(),
      });
      this.logger.log(
        `Referral recorded: ${
          referrer.userId
            ? `user ${referrer.userId}`
            : `partner ${referrer.partnerId}`
        } -> ${referredUserId}`,
      );
    } catch (err) {
      this.logger.warn(
        `Failed to record referral for ${referredUserId}: ${(err as Error).message}`,
      );
    }
  }
}
