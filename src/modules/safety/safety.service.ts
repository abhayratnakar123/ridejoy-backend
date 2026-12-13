import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Safety hearts. A woman traveler sees a pink heart on stays where other
 * women said they felt safe. Every rider sees a rainbow "Open and affirming"
 * heart where the host marked themselves LGBTQ+ friendly or guests said it
 * felt open and affirming: nobody is asked who they are to see it. Nothing
 * here ever tells a host who answered what.
 */

export const LGBTQ_ANSWERS = ['yes', 'no', 'prefer_not'] as const;
export type LgbtqAnswer = (typeof LGBTQ_ANSWERS)[number];

/** Answers needed before a heart shows (the host's own LGBTQ+ friendly mark counts on its own). */
export const HEART_MIN_ANSWERS = 2;

/** "Woman", "Female", "Trans woman", "cis woman", "F"… but not "Male" or "Non-binary". */
export function isWoman(gender: string | null | undefined): boolean {
  const g = (gender ?? '').trim().toLowerCase();
  if (!g) return false;
  if (/^f$/.test(g)) return true;
  return (
    /\b(woman|women|female|girl|lady)\b/.test(g) &&
    !/\bnon[- ]?binary\b/.test(g)
  );
}

export interface ViewerIdentity {
  woman: boolean;
  lgbtq: boolean;
  lgbtqAnswer: LgbtqAnswer | null;
  gender: string | null;
}

export interface SafetyHearts {
  /** Shown only to women travelers. */
  womenFeltSafe?: true;
  /** Shown to every rider. */
  lgbtqAffirming?: true;
}

const NOBODY: ViewerIdentity = {
  woman: false,
  lgbtq: false,
  lgbtqAnswer: null,
  gender: null,
};

@Injectable()
export class SafetyService {
  private readonly logger = new Logger(SafetyService.name);

  constructor(private readonly db: DataSource) {}

  async identity(userId: string | null | undefined): Promise<ViewerIdentity> {
    if (!userId) return NOBODY;
    try {
      const rows: Array<{
        gender: string | null;
        identifies_lgbtq: string | null;
      }> = await this.db.query(
        `SELECT gender, identifies_lgbtq FROM traveler_profiles WHERE user_id = $1 LIMIT 1`,
        [userId],
      );
      const r = rows[0];
      if (!r) return NOBODY;
      const answer = (LGBTQ_ANSWERS as readonly string[]).includes(
        r.identifies_lgbtq ?? '',
      )
        ? (r.identifies_lgbtq as LgbtqAnswer)
        : null;
      return {
        woman: isWoman(r.gender),
        lgbtq: answer === 'yes',
        lgbtqAnswer: answer,
        gender: r.gender,
      };
    } catch (e) {
      this.logger.warn(`identity lookup failed: ${(e as Error).message}`);
      return NOBODY;
    }
  }

  async setLgbtq(
    userId: string,
    answer: LgbtqAnswer | null,
  ): Promise<ViewerIdentity> {
    await this.db.query(
      `UPDATE traveler_profiles SET identifies_lgbtq = $2 WHERE user_id = $1`,
      [userId, answer],
    );
    return this.identity(userId);
  }

  /** Hearts for these listings, as this viewer may see them. Empty for everyone else. */
  async heartsFor(
    propertyIds: string[],
    viewer: ViewerIdentity,
  ): Promise<Map<string, SafetyHearts>> {
    const out = new Map<string, SafetyHearts>();
    if (propertyIds.length === 0) return out;
    try {
      const rows: Array<{
        id: string;
        women_yes: number;
        lgbtq_yes: number;
        host_friendly: boolean;
      }> = await this.db.query(
        `SELECT p.id,
                  (SELECT COUNT(*)::int FROM reviews r
                    WHERE r.property_id = p.id AND r.women_felt_safe = true) AS women_yes,
                  (SELECT COUNT(*)::int FROM reviews r
                    WHERE r.property_id = p.id AND r.lgbtq_affirming = true) AS lgbtq_yes,
                  EXISTS (
                    SELECT 1 FROM form_submissions s
                     WHERE s.user_id = p.owner_id
                       AND (s.answers -> 'love_about' @> '["lgbtq_friendly"]'::jsonb
                            OR s.answers ->> 'love_about' LIKE '%lgbtq_friendly%')
                  ) AS host_friendly
             FROM properties p
            WHERE p.id = ANY($1::uuid[])`,
        [propertyIds],
      );
      for (const r of rows) {
        const h: SafetyHearts = {};
        if (viewer.woman && Number(r.women_yes) >= HEART_MIN_ANSWERS)
          h.womenFeltSafe = true;
        if (r.host_friendly || Number(r.lgbtq_yes) >= HEART_MIN_ANSWERS) {
          h.lgbtqAffirming = true;
        }
        if (h.womenFeltSafe || h.lgbtqAffirming) out.set(r.id, h);
      }
    } catch (e) {
      this.logger.warn(`hearts lookup failed: ${(e as Error).message}`);
    }
    return out;
  }
}
