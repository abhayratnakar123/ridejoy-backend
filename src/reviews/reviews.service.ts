import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Review } from './entities/review.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { CreateReviewDto } from './dto/create-review.dto';
import { CreateHostReviewDto } from './dto/create-host-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
import { RatingSummaryDto, ReviewResponseDto } from './dto/review-response.dto';
import { BadgesService } from '../badges/badges.service';
import { Report } from '../reports/entities/report.entity';
import { SafetyService } from '../modules/safety/safety.service';
import { PushService } from '../services/push/push.service';
import { PushRole } from '../services/push/push-types';

// Booking statuses that make either party eligible to review the other.
// Reviews open only after checkout (the bookings cron marks stays completed).
const REVIEWABLE_STATUSES = ['completed'];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(Review)
    private readonly reviews: Repository<Review>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly badges: BadgesService,
    private readonly safety: SafetyService,
    private readonly push: PushService,
    @InjectRepository(Report)
    private readonly reports: Repository<Report>,
  ) {}

  /**
   * A woman or LGBTQ+ guest said they did not feel safe or welcome. It goes to
   * the team's reports queue as a safety report; the host is not notified,
   * and the heart is left to the team's judgment.
   */
  private async flagSafetyConcern(
    review: Review,
    property: Property,
    bookingId: string,
  ): Promise<void> {
    const who = [
      review.womenFeltSafe === false
        ? 'a woman guest said she did not feel safe'
        : null,
      review.lgbtqAffirming === false
        ? 'a guest said it did not feel open and affirming'
        : null,
    ]
      .filter(Boolean)
      .join('; ');
    await this.reports.save(
      this.reports.create({
        reporterId: review.authorId,
        reportedUserId: property.ownerId,
        bookingId,
        category: 'safety',
        body:
          `Safety check from a review of "${property.title}": ${who}. ` +
          `Rating ${review.rating}/5.` +
          (review.text
            ? ` Their review: "${review.text.slice(0, 1500)}"`
            : '') +
          ' The host has not been told. Hearts stay as they are unless you change them.',
        status: 'open',
      }),
    );
  }

  /**
   * Guests who stayed say whether a long rig fits. A listing earns the
   * Big-rig friendly tag once a guest says yes and none say no; it is never
   * taken away here (a "no" on a tagged stop is for the team to look at).
   */
  private async updateBigRigTag(propertyId: string): Promise<void> {
    const rows = await this.reviews
      .createQueryBuilder('r')
      .select('COUNT(*) FILTER (WHERE r.big_rig_friendly = true)', 'yes')
      .addSelect('COUNT(*) FILTER (WHERE r.big_rig_friendly = false)', 'no')
      .where('r.property_id = :propertyId', { propertyId })
      .andWhere("r.status = 'published'")
      .getRawOne<{ yes: string; no: string }>();
    const yes = Number(rows?.yes ?? 0);
    const no = Number(rows?.no ?? 0);
    if (yes >= 1 && no === 0) {
      await this.properties.query(
        `UPDATE properties
            SET amenities = jsonb_set(COALESCE(amenities, '{}'::jsonb), '{bigRigFriendly}', 'true'::jsonb, true)
          WHERE id = $1 AND jsonb_typeof(COALESCE(amenities, '{}'::jsonb)) = 'object'`,
        [propertyId],
      );
    }
  }

  async create(
    travelerId: string,
    dto: CreateReviewDto,
  ): Promise<ReviewResponseDto> {
    const property = await this.properties.findOne({
      where: { id: dto.propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property ${dto.propertyId} not found`);
    }

    if (property.ownerId === travelerId) {
      throw new BadRequestException('You cannot review your own property');
    }

    // Reviews are per-booking: the traveler reviews a specific completed stay,
    // so the booking must be theirs, for this property, and completed.
    const booking = await this.bookings.findOne({
      where: { id: dto.bookingId, travelerId, propertyId: dto.propertyId },
    });
    if (!booking) {
      throw new ForbiddenException(
        'You can only review a booking of yours for this property',
      );
    }
    if (!REVIEWABLE_STATUSES.includes(booking.status)) {
      throw new ForbiddenException(
        'You can review a stay only after it is completed',
      );
    }

    // One review per stay — keyed on the booking, so a repeat guest can review
    // each separate stay at the same property.
    const existing = await this.reviews.findOne({
      where: { authorId: travelerId, bookingId: booking.id },
    });
    if (existing) {
      throw new ConflictException('You have already reviewed this stay');
    }

    const identity = await this.safety.identity(travelerId);
    const review = this.reviews.create({
      authorId: travelerId,
      recipientId: property.ownerId,
      propertyId: dto.propertyId,
      bookingId: booking.id,
      rating: dto.rating,
      text: dto.text ?? null,
      photos: dto.photos ?? null,
      bigRigFriendly: dto.bigRigFriendly ?? null,
      // Only a woman's / an LGBTQ+ rider's answer counts toward its heart.
      womenFeltSafe: identity.woman ? (dto.womenFeltSafe ?? null) : null,
      lgbtqAffirming: dto.lgbtqAffirming ?? null,
      stickers: dto.stickers ?? null,
      status: 'sealed',
      publishedAt: null,
    });
    const saved = await this.reviews.save(review);
    await this.sealOrReveal(saved, property.title);

    if (saved.womenFeltSafe === false || saved.lgbtqAffirming === false) {
      await this.flagSafetyConcern(saved, property, booking.id).catch(
        () => undefined,
      );
    }
    if (dto.bigRigFriendly !== undefined) {
      await this.updateBigRigTag(dto.propertyId).catch(() => undefined);
    }

    // Re-evaluate badges for the author (review-count badges) and the recipient
    // (received-rating badges). Non-fatal: a badge failure must not fail the
    // review write. evaluateForUser already swallows per-badge errors, but guard
    // the call itself too.
    await this.badges.evaluateForUser(travelerId).catch(() => undefined);
    await this.badges.evaluateForUser(property.ownerId).catch(() => undefined);

    const [author, recipient] = await Promise.all([
      this.users.findOne({ where: { id: travelerId } }),
      this.users.findOne({ where: { id: property.ownerId } }),
    ]);
    return this.toResponse(saved, author, recipient);
  }

  /**
   * Host → traveler profile review. The host must own the property of the
   * given booking and the stay must be completed. Stored with a null
   * propertyId so it never surfaces in property review listings — it belongs
   * to the traveler's profile (see listForUser).
   */
  async createForTraveler(
    hostId: string,
    dto: CreateHostReviewDto,
  ): Promise<ReviewResponseDto> {
    const booking = await this.bookings.findOne({
      where: { id: dto.bookingId },
    });
    if (!booking) {
      throw new NotFoundException(`Booking ${dto.bookingId} not found`);
    }
    if (!booking.propertyId) {
      throw new BadRequestException('This booking is not linked to a property');
    }

    const property = await this.properties.findOne({
      where: { id: booking.propertyId },
    });
    if (!property || property.ownerId !== hostId) {
      throw new ForbiddenException(
        'You can only review travelers who booked one of your properties',
      );
    }
    if (!REVIEWABLE_STATUSES.includes(booking.status)) {
      throw new ForbiddenException(
        'You can review a traveler only after their stay is completed',
      );
    }

    const existing = await this.reviews.findOne({
      where: { authorId: hostId, bookingId: booking.id, propertyId: IsNull() },
    });
    if (existing) {
      throw new ConflictException(
        'You have already reviewed the traveler for this booking',
      );
    }

    const review = this.reviews.create({
      authorId: hostId,
      recipientId: booking.travelerId,
      propertyId: null,
      bookingId: booking.id,
      rating: dto.rating,
      text: dto.text ?? null,
      photos: dto.photos ?? null,
      stickers: dto.stickers ?? null,
      status: 'sealed',
      publishedAt: null,
    });
    const saved = await this.reviews.save(review);
    await this.sealOrReveal(saved, property.title);

    await this.badges.evaluateForUser(hostId).catch(() => undefined);
    await this.badges
      .evaluateForUser(booking.travelerId)
      .catch(() => undefined);

    const [author, recipient] = await Promise.all([
      this.users.findOne({ where: { id: hostId } }),
      this.users.findOne({ where: { id: booking.travelerId } }),
    ]);
    return this.toResponse(saved, author, recipient);
  }

  async update(
    travelerId: string,
    reviewId: string,
    dto: UpdateReviewDto,
  ): Promise<ReviewResponseDto> {
    const review = await this.reviews.findOne({ where: { id: reviewId } });
    if (!review) {
      throw new NotFoundException(`Review ${reviewId} not found`);
    }
    if (review.authorId !== travelerId) {
      throw new ForbiddenException('You can only edit your own reviews');
    }
    if (review.status === 'removed' || review.status === 'flagged') {
      throw new BadRequestException(
        'This review is under moderation or removed and cannot be edited',
      );
    }
    if (
      dto.rating === undefined &&
      dto.text === undefined &&
      dto.photos === undefined
    ) {
      throw new BadRequestException('Nothing to update');
    }

    if (dto.rating !== undefined) review.rating = dto.rating;
    if (dto.text !== undefined) review.text = dto.text;
    if (dto.photos !== undefined) review.photos = dto.photos;
    const saved = await this.reviews.save(review);

    // Rating may have changed — re-check review badges for both sides.
    await this.badges.evaluateForUser(review.authorId).catch(() => undefined);
    await this.badges
      .evaluateForUser(review.recipientId)
      .catch(() => undefined);

    const author = await this.users.findOne({ where: { id: travelerId } });
    return this.toResponse(saved, author);
  }

  async remove(travelerId: string, reviewId: string): Promise<void> {
    const review = await this.reviews.findOne({ where: { id: reviewId } });
    if (!review) {
      throw new NotFoundException(`Review ${reviewId} not found`);
    }
    if (review.authorId !== travelerId) {
      throw new ForbiddenException('You can only delete your own reviews');
    }

    await this.reviews.delete(review.id);

    await this.badges.evaluateForUser(review.authorId).catch(() => undefined);
    await this.badges
      .evaluateForUser(review.recipientId)
      .catch(() => undefined);
  }

  async listForProperty(
    propertyId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    data: ReviewResponseDto[];
    page: number;
    limit: number;
    total: number;
  }> {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;

    const [rows, total] = await this.reviews.findAndCount({
      where: { propertyId, status: 'published' },
      order: { createdAt: 'DESC' },
      skip,
      take,
    });

    const authorIds = [...new Set(rows.map((r) => r.authorId))];
    const authors = authorIds.length
      ? await this.users.find({ where: { id: In(authorIds) } })
      : [];
    const byId = new Map(authors.map((u) => [u.id, u]));

    return {
      data: rows.map((r) => this.toResponse(r, byId.get(r.authorId) ?? null)),
      page: Math.max(page, 1),
      limit: take,
      total,
    };
  }

  async summaryForProperty(propertyId: string): Promise<RatingSummaryDto> {
    const rows = await this.reviews
      .createQueryBuilder('r')
      .select('r.rating', 'rating')
      .addSelect('COUNT(*)', 'count')
      .where('r.property_id = :propertyId', { propertyId })
      .andWhere("r.status = 'published'")
      .groupBy('r.rating')
      .getRawMany<{ rating: number; count: string }>();

    return this.buildSummary(rows);
  }

  private buildSummary(
    rows: { rating: number; count: string }[],
  ): RatingSummaryDto {
    const breakdown: Record<string, number> = {
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
    };
    let total = 0;
    let weighted = 0;
    for (const row of rows) {
      const n = Number(row.count);
      breakdown[String(row.rating)] = n;
      total += n;
      weighted += row.rating * n;
    }

    return {
      count: total,
      average: total ? Math.round((weighted / total) * 10) / 10 : 0,
      breakdown,
    };
  }

  /**
   * Aggregated published-review rating for a set of properties in one grouped
   * query. Used to decorate listing cards (browse, favorites, host listings).
   * Properties with no published reviews are absent from the map.
   */
  async ratingsForProperties(
    propertyIds: string[],
  ): Promise<Map<string, { average: number; count: number }>> {
    if (propertyIds.length === 0) return new Map();

    const rows = await this.reviews
      .createQueryBuilder('r')
      .select('r.property_id', 'propertyId')
      .addSelect('AVG(r.rating)', 'average')
      .addSelect('COUNT(*)', 'count')
      .where('r.property_id IN (:...ids)', { ids: propertyIds })
      .andWhere("r.status = 'published'")
      .groupBy('r.property_id')
      .getRawMany<{ propertyId: string; average: string; count: string }>();

    return new Map(
      rows.map((r) => [
        r.propertyId,
        {
          average: Math.round(Number(r.average) * 10) / 10,
          count: Number(r.count),
        },
      ]),
    );
  }

  /**
   * Published reviews received by a user, newest first. For a host these are
   * the property reviews travelers left (recipientId = property owner); for a
   * traveler these are host-written profile reviews. Public — powers the
   * reviews section of both profile screens.
   */
  async listForUser(
    userId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    data: ReviewResponseDto[];
    page: number;
    limit: number;
    total: number;
  }> {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;

    const [rows, total] = await this.reviews.findAndCount({
      where: { recipientId: userId, status: 'published' },
      order: { createdAt: 'DESC' },
      skip,
      take,
    });

    const authorIds = [...new Set(rows.map((r) => r.authorId))];
    const authors = authorIds.length
      ? await this.users.find({ where: { id: In(authorIds) } })
      : [];
    const byId = new Map(authors.map((u) => [u.id, u]));

    return {
      data: rows.map((r) => this.toResponse(r, byId.get(r.authorId) ?? null)),
      page: Math.max(page, 1),
      limit: take,
      total,
    };
  }

  async summaryForUser(userId: string): Promise<RatingSummaryDto> {
    const rows = await this.reviews
      .createQueryBuilder('r')
      .select('r.rating', 'rating')
      .addSelect('COUNT(*)', 'count')
      .where('r.recipient_id = :userId', { userId })
      .andWhere("r.status = 'published'")
      .groupBy('r.rating')
      .getRawMany<{ rating: number; count: string }>();

    return this.buildSummary(rows);
  }

  /**
   * Riders the host can still review: their completed stays from the last
   * 30 days that the host hasn't reviewed yet, most recent first.
   */
  async toWriteForHost(hostId: string): Promise<
    {
      bookingId: string;
      riderName: string | null;
      riderPhotoUrl: string | null;
      listingTitle: string | null;
      checkOutDate: string | null;
    }[]
  > {
    const rows: {
      booking_id: string;
      first_name: string | null;
      preferred_name: string | null;
      last_name: string | null;
      profile_photo_url: string | null;
      title: string | null;
      check_out_date: string | null;
    }[] = await this.bookings.query(
      `SELECT b.id AS booking_id, u.first_name, u.preferred_name, u.last_name, u.profile_photo_url,
              p.title, COALESCE(b.check_out_date, b.check_in_date)::text AS check_out_date
         FROM bookings b
         JOIN properties p ON p.id = b.property_id AND p.owner_id = $1
         LEFT JOIN users u ON u.id = b.traveler_id
        WHERE b.status::text = ANY($2)
          AND COALESCE(b.check_out_date, b.check_in_date) >= CURRENT_DATE - 30
          AND NOT EXISTS (
            SELECT 1 FROM reviews r
             WHERE r.author_id = $1 AND r.booking_id = b.id AND r.property_id IS NULL
          )
        ORDER BY COALESCE(b.check_out_date, b.check_in_date) DESC
        LIMIT 20`,
      [hostId, REVIEWABLE_STATUSES],
    );
    return rows.map((r) => {
      const first = r.preferred_name?.trim() || r.first_name?.trim() || '';
      const initial = r.last_name?.trim() ? `${r.last_name.trim()[0]}.` : '';
      return {
        bookingId: r.booking_id,
        riderName: [first, initial].filter(Boolean).join(' ') || null,
        riderPhotoUrl: r.profile_photo_url,
        listingTitle: r.title,
        checkOutDate: r.check_out_date,
      };
    });
  }

  async listMine(userId: string): Promise<ReviewResponseDto[]> {
    const rows = await this.reviews.find({
      where: { authorId: userId },
      order: { createdAt: 'DESC' },
    });
    const author = await this.users.findOne({ where: { id: userId } });

    // Resolve who each review is about so "my reviews" screens can show the
    // reviewed traveler/host, not just the text.
    const recipientIds = [...new Set(rows.map((r) => r.recipientId))];
    const recipients = recipientIds.length
      ? await this.users.find({ where: { id: In(recipientIds) } })
      : [];
    const byId = new Map(recipients.map((u) => [u.id, u]));

    return rows.map((r) =>
      this.toResponse(r, author, byId.get(r.recipientId) ?? null),
    );
  }

  /** id + display name + photo for embedding a user in a review response. */
  private toUserSummary(id: string, user: User | null) {
    const name = user
      ? [user.firstName, user.lastName].filter(Boolean).join(' ') || null
      : null;
    return { id, name, profilePhotoUrl: user?.profilePhotoUrl ?? null };
  }

  /**
   * `recipient` is only embedded when the caller resolved it (create + /mine
   * flows); public listings omit it — there the profile/property being viewed
   * already implies who the reviews are about.
   */
  private toResponse(
    review: Review,
    author: User | null,
    recipient?: User | null,
  ): ReviewResponseDto {
    return {
      id: review.id,
      propertyId: review.propertyId,
      rating: review.rating,
      text: review.text,
      photos: (review.photos as string[] | null) ?? null,
      author: this.toUserSummary(review.authorId, author),
      ...(recipient !== undefined && {
        recipient: this.toUserSummary(review.recipientId, recipient),
      }),
      bookingId: review.bookingId,
      createdAt: review.createdAt,
      sealed: review.status === 'sealed',
      stickers: review.stickers ?? null,
    };
  }

  /**
   * Double-blind reviews: neither side sees the other's review until both
   * have written one. When the second review lands, both are revealed at
   * once. Until then the first one stays sealed and the other side gets a
   * nudge to write theirs.
   */
  private async sealOrReveal(
    saved: Review,
    listingTitle: string | null,
  ): Promise<void> {
    if (!saved.bookingId) {
      await this.reveal([saved]);
      return;
    }
    const other = await this.reviews.findOne({
      where: {
        bookingId: saved.bookingId,
        authorId: saved.recipientId,
        recipientId: saved.authorId,
      },
    });
    if (other) {
      await this.reveal(other.status === 'sealed' ? [saved, other] : [saved]);
      return;
    }
    await this.nudgeOtherSide(saved, listingTitle).catch(() => undefined);
  }

  /** Publish sealed reviews and refresh everything that counts them. */
  private async reveal(rows: Review[]): Promise<void> {
    const now = new Date();
    for (const r of rows) {
      if (r.status !== 'sealed') continue;
      r.status = 'published';
      r.publishedAt = now;
      await this.reviews.save(r);
    }
    for (const r of rows) {
      if (r.propertyId) {
        await this.updateBigRigTag(r.propertyId).catch(() => undefined);
      }
      await this.badges.evaluateForUser(r.authorId).catch(() => undefined);
      await this.badges.evaluateForUser(r.recipientId).catch(() => undefined);
    }
  }

  private async nudgeOtherSide(
    saved: Review,
    listingTitle: string | null,
  ): Promise<void> {
    const author = await this.users.findOne({ where: { id: saved.authorId } });
    const name =
      author?.preferredName?.trim() ||
      author?.firstName?.trim() ||
      'Your guest';
    if (saved.propertyId) {
      // Traveler signed the guest book → ask the host to sign their journal.
      await this.push.sendToUser(saved.recipientId, {
        title: `${name} signed your guest book 💖`,
        body: `Sign ${name}'s travel journal to see what they wrote.`,
        data: {
          type: 'host_review_request',
          role: PushRole.host,
          bookingId: saved.bookingId,
          guestName: name,
          listingTitle,
        },
      });
    } else {
      // Host signed the traveler's journal → ask the traveler to sign back.
      await this.push.sendToUser(saved.recipientId, {
        title: `Your host signed your travel journal 💖`,
        body: `Sign their guest book${listingTitle ? ` at ${listingTitle}` : ''} to see what they wrote.`,
        data: {
          type: 'traveler_review_request',
          role: PushRole.traveler,
          bookingId: saved.bookingId,
          propertyId: null,
          listingTitle,
        },
      });
    }
  }

  /**
   * Reminder nudges for whoever hasn't signed yet while the other side's note
   * waits sealed: 3, 7 and 12 days after checkout (it opens on its own at 14).
   * Keyed on the checkout day, so one daily run sends each nudge once.
   */
  async nudgeSealed(now = new Date()): Promise<number> {
    const rows: {
      booking_id: string;
      recipient_id: string;
      is_guest_book: boolean;
      days: number;
      author_first: string | null;
      listing_title: string | null;
    }[] = await this.reviews.query(
      `SELECT r.booking_id, r.recipient_id,
              (r.property_id IS NOT NULL) AS is_guest_book,
              ($1::date - COALESCE(b.check_out_date, b.check_in_date))::int AS days,
              COALESCE(NULLIF(u.preferred_name, ''), u.first_name) AS author_first,
              p.title AS listing_title
         FROM reviews r
         JOIN bookings b ON b.id = r.booking_id
         LEFT JOIN users u ON u.id = r.author_id
         LEFT JOIN properties p ON p.id = b.property_id
        WHERE r.status = 'sealed'
          AND ($1::date - COALESCE(b.check_out_date, b.check_in_date)) IN (3, 7, 12)
          AND NOT EXISTS (
            SELECT 1 FROM reviews o
             WHERE o.booking_id = r.booking_id AND o.author_id = r.recipient_id
          )`,
      [now.toISOString().slice(0, 10)],
    );
    let sent = 0;
    for (const r of rows) {
      const name =
        r.author_first?.trim() ||
        (r.is_guest_book ? 'Your guest' : 'Your host');
      // Traveler wrote in the guest book → the host signs the traveler's journal, and vice versa.
      const theirs = r.is_guest_book ? 'travel journal' : 'guest book';
      const copy =
        r.days === 3
          ? {
              title: `${name} left you a note 💌`,
              body: `Sign their ${theirs} to open it.`,
            }
          : r.days === 7
            ? {
                title: `Your note from ${name} is waiting 💌`,
                body: `It opens on its own in a week. Sign their ${theirs} first so they hear from you too.`,
              }
            : {
                title: `${name}'s note opens in 2 days`,
                body: `Sign their ${theirs} today so your notes open together 💖`,
              };
      const ok = await this.push
        .sendToUser(r.recipient_id, {
          ...copy,
          data: r.is_guest_book
            ? {
                type: 'host_review_request',
                role: PushRole.host,
                bookingId: r.booking_id,
                guestName: name,
                listingTitle: r.listing_title,
              }
            : {
                type: 'traveler_review_request',
                role: PushRole.traveler,
                bookingId: r.booking_id,
                propertyId: null,
                listingTitle: r.listing_title,
              },
        })
        .then(() => true)
        .catch(() => false);
      if (ok) sent++;
    }
    return sent;
  }

  /**
   * Reveal reviews still sealed 14 days after checkout, so one side never
   * waits forever on the other. Returns how many were revealed.
   */
  async revealExpired(now = new Date()): Promise<number> {
    const due: { id: string }[] = await this.reviews.query(
      `SELECT r.id
         FROM reviews r
         LEFT JOIN bookings b ON b.id = r.booking_id
        WHERE r.status = 'sealed'
          AND COALESCE(b.check_out_date, b.check_in_date, r.created_at::date)
              <= ($1::date - 14)`,
      [now.toISOString().slice(0, 10)],
    );
    if (due.length === 0) return 0;
    const rows = await this.reviews.find({
      where: { id: In(due.map((d) => d.id)) },
    });
    await this.reveal(rows);
    return rows.length;
  }
}
