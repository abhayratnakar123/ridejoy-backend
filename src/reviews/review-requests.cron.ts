import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { PushService } from '../services/push/push.service';
import { PushRole } from '../services/push/push-types';
import { EmailService } from '../services/email/email.service';

/**
 * Wording approved by the RideJoy team (Nov 2026).
 * Set to false to pause the morning-after review requests.
 */
export const REVIEW_REQUESTS_ENABLED = true;

const WEB = 'https://www.ridejoy.com';

interface Due {
  booking_id: string;
  property_id: string;
  property_title: string;
  traveler_id: string;
  host_id: string;
  traveler_first: string | null;
  traveler_email: string | null;
  host_first: string | null;
  host_email: string | null;
  traveler_reviewed: boolean;
  host_reviewed: boolean;
}

/**
 * The morning after checkout, ask both sides how it went: the traveler
 * reviews the stay (with the big-rig and safety questions), the host reviews
 * the guest. One ask per booking per side, and never for a stay already reviewed.
 */
@Injectable()
export class ReviewRequestsCron {
  private readonly logger = new Logger(ReviewRequestsCron.name);

  constructor(
    private readonly db: DataSource,
    private readonly push: PushService,
    private readonly email: EmailService,
  ) {}

  @Cron('0 14 * * *') // 14:00 UTC = 9am Eastern, after the 03:00 completion run
  async run(): Promise<void> {
    if (!REVIEW_REQUESTS_ENABLED) return;
    await this.sendFor(new Date());
  }

  /** Bookings that checked out the day before `now` (UTC). Exposed for tests. */
  async sendFor(now: Date): Promise<{ travelers: number; hosts: number }> {
    const y = new Date(now);
    y.setUTCDate(y.getUTCDate() - 1);
    const yesterday = y.toISOString().slice(0, 10);

    const rows: Due[] = await this.db.query(
      `SELECT b.id AS booking_id, b.property_id, p.title AS property_title,
              b.traveler_id, b.host_id,
              COALESCE(NULLIF(tp.preferred_name, ''), t.first_name) AS traveler_first, t.email AS traveler_email,
              h.first_name AS host_first, h.email AS host_email,
              EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id AND r.author_id = b.traveler_id) AS traveler_reviewed,
              EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id AND r.author_id = b.host_id) AS host_reviewed
         FROM bookings b
         JOIN properties p ON p.id = b.property_id
         JOIN users t ON t.id = b.traveler_id
         LEFT JOIN users h ON h.id = b.host_id
         LEFT JOIN traveler_profiles tp ON tp.user_id = b.traveler_id
        WHERE b.status = 'completed' AND b.check_out_date = $1`,
      [yesterday],
    );

    // A cart of several stays is one trip: one ask per traveler, per host-and-guest.
    const askedTraveler = new Set<string>();
    const askedHost = new Set<string>();
    let travelers = 0;
    let hosts = 0;
    for (const r of rows) {
      const guest = r.traveler_first?.trim() || 'your guest';
      if (!r.traveler_reviewed && !askedTraveler.has(r.traveler_id)) {
        askedTraveler.add(r.traveler_id);
        travelers++;
        await this.push
          .sendToUser(r.traveler_id, {
            title: 'How was your stay? 🐴',
            body: `Tell other riders about ${r.property_title}. It takes a minute.`,
            data: {
              type: 'traveler_review_request',
              role: PushRole.traveler,
              bookingId: r.booking_id,
              propertyId: r.property_id,
              listingTitle: r.property_title,
              link: `${WEB}/applink/review/${r.booking_id}`,
            },
          })
          .catch((e) =>
            this.logger.warn(`review push failed: ${(e as Error).message}`),
          );
        if (r.traveler_email) {
          await this.email
            .sendReviewRequestToTraveler(r.traveler_email, {
              firstName: r.traveler_first,
              propertyTitle: r.property_title,
              otherName: 'your host',
              reviewUrl: `${WEB}/applink/review/${r.booking_id}`,
            })
            .catch((e) =>
              this.logger.warn(`review email failed: ${(e as Error).message}`),
            );
        }
      }
      const hostKey = `${r.host_id}:${r.traveler_id}`;
      if (r.host_id && !r.host_reviewed && !askedHost.has(hostKey)) {
        askedHost.add(hostKey);
        hosts++;
        await this.push
          .sendToUser(r.host_id, {
            title: `How was hosting ${guest}?`,
            body: 'A quick review helps other hosts welcome great riders.',
            data: {
              type: 'host_review_request',
              role: PushRole.host,
              bookingId: r.booking_id,
              guestName: guest,
              listingTitle: r.property_title,
              link: `${WEB}/applink/host/review/${r.booking_id}`,
            },
          })
          .catch((e) =>
            this.logger.warn(`review push failed: ${(e as Error).message}`),
          );
        if (r.host_email) {
          await this.email
            .sendReviewRequestToHost(r.host_email, {
              firstName: r.host_first,
              propertyTitle: r.property_title,
              otherName: guest,
              reviewUrl: `${WEB}/applink/host/review/${r.booking_id}`,
            })
            .catch((e) =>
              this.logger.warn(`review email failed: ${(e as Error).message}`),
            );
        }
      }
    }
    if (travelers || hosts) {
      this.logger.log(
        `Review requests for ${yesterday}: ${travelers} travelers, ${hosts} hosts`,
      );
    }
    return { travelers, hosts };
  }
}
