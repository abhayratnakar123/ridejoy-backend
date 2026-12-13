import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ReviewsService } from './reviews.service';

/**
 * Daily: nudge whoever hasn't signed (days 3, 7, 12 after checkout), then
 * reveal reviews still sealed 14 days after checkout.
 */
@Injectable()
export class ReviewsRevealCron {
  private readonly logger = new Logger(ReviewsRevealCron.name);

  constructor(private readonly reviews: ReviewsService) {}

  @Cron('30 13 * * *') // 13:30 UTC, just before the morning review requests
  async run(): Promise<void> {
    const nudged = await this.reviews.nudgeSealed().catch((e: unknown) => {
      this.logger.error(`Nudges failed: ${String(e)}`);
      return 0;
    });
    if (nudged > 0) this.logger.log(`Sent ${nudged} sealed-review nudge(s)`);
    const n = await this.reviews.revealExpired().catch((e: unknown) => {
      this.logger.error(`Reveal failed: ${String(e)}`);
      return 0;
    });
    if (n > 0) this.logger.log(`Revealed ${n} sealed review(s) after 14 days`);
  }
}
