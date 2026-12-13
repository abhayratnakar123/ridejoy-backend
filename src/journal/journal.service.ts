import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { JournalPhoto } from './entities/journal-photo.entity';
import { User } from '../users/entities/user.entity';
import { Review } from '../reviews/entities/review.entity';
import { AddJournalPhotoDto } from './dto/journal.dto';

export const DEFAULT_JOURNAL_COLORS = ['#F28DA6', '#7FD1C7'];
const MAX_PHOTOS_PER_STAY = 30;
/** Sealed notes open on their own this many days after checkout. */
const REVEAL_DAYS = 14;

interface StayRow {
  booking_id: string;
  check_in: string | null;
  check_out: string | null;
  property_id: string;
  title: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  cover_image: string | null;
  other_id: string | null;
  other_first: string | null;
  other_last: string | null;
  other_photo: string | null;
}

export interface JournalNote {
  id: string;
  rating: number | null;
  text: string | null;
  stickers: string[];
  photos: string[];
  sealed: boolean;
  /** For a sealed note: the day it opens on its own. */
  opensOn: string | null;
  createdAt: Date;
}

const COVER_SQL = `(SELECT m.url FROM property_media m
   WHERE m.property_id = p.id AND m.media_type = 'photo'
   ORDER BY m.is_cover DESC, m.display_order ASC LIMIT 1)`;

function displayName(first: string | null, last: string | null): string | null {
  const f = first?.trim() || '';
  const l = last?.trim() ? `${last.trim()[0]}.` : '';
  return [f, l].filter(Boolean).join(' ') || null;
}

function opensOn(
  checkOut: string | null,
  checkIn: string | null,
): string | null {
  const base = checkOut || checkIn;
  if (!base) return null;
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + REVEAL_DAYS);
  return d.toISOString().slice(0, 10);
}

/**
 * The two-way travel journal & guest book.
 *
 * One note, two books: when a rider signs a host's guest book, that same
 * review is the entry in the rider's own journal; the host's note back lives
 * only in the rider's journal. Nothing is stored twice — both views read the
 * same reviews, plus the rider's private trip photos.
 */
@Injectable()
export class JournalService {
  constructor(
    private readonly db: DataSource,
    @InjectRepository(JournalPhoto)
    private readonly photos: Repository<JournalPhoto>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(Review)
    private readonly reviews: Repository<Review>,
  ) {}

  private toNote(
    r: Review,
    stay: StayRow,
    viewerIsAuthor: boolean,
  ): JournalNote | null {
    if (r.status === 'removed') return null;
    // Someone else's note that hasn't opened yet: only that it exists.
    const hidden = r.status !== 'published' && !viewerIsAuthor;
    if (hidden && r.status !== 'sealed') return null; // under moderation
    return {
      id: r.id,
      rating: hidden ? null : r.rating,
      text: hidden ? null : r.text,
      stickers: hidden ? [] : (r.stickers ?? []),
      photos: hidden ? [] : ((r.photos as string[] | null) ?? []),
      sealed: r.status === 'sealed',
      opensOn:
        r.status === 'sealed' ? opensOn(stay.check_out, stay.check_in) : null,
      createdAt: r.createdAt,
    };
  }

  private async reviewsFor(bookingIds: string[]): Promise<Review[]> {
    if (bookingIds.length === 0) return [];
    return this.reviews
      .createQueryBuilder('r')
      .where('r.booking_id IN (:...ids)', { ids: bookingIds })
      .getMany();
  }

  /** A rider's travel journal: every completed stay, newest first. */
  async travelerJournal(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const stays: StayRow[] = await this.db.query(
      `SELECT b.id AS booking_id, b.check_in_date::text AS check_in, b.check_out_date::text AS check_out,
              p.id AS property_id, p.title, p.city, p.state, p.country,
              p.latitude::float AS latitude, p.longitude::float AS longitude,
              ${COVER_SQL} AS cover_image,
              h.id AS other_id, COALESCE(NULLIF(h.preferred_name, ''), h.first_name) AS other_first,
              h.last_name AS other_last, h.profile_photo_url AS other_photo
         FROM bookings b
         JOIN properties p ON p.id = b.property_id
         LEFT JOIN users h ON h.id = p.owner_id
        WHERE b.traveler_id = $1 AND b.status::text = 'completed'
        ORDER BY COALESCE(b.check_in_date, b.created_at::date) DESC
        LIMIT 300`,
      [userId],
    );
    const ids = stays.map((s) => s.booking_id);
    const [reviews, photos] = await Promise.all([
      this.reviewsFor(ids),
      ids.length
        ? this.photos
            .createQueryBuilder('ph')
            .where('ph.user_id = :userId', { userId })
            .andWhere('ph.booking_id IN (:...ids)', { ids })
            .orderBy('ph.created_at', 'ASC')
            .getMany()
        : Promise.resolve([] as JournalPhoto[]),
    ]);

    const entries = stays.map((s) => {
      const mine = reviews.find(
        (r) =>
          r.bookingId === s.booking_id && r.authorId === userId && r.propertyId,
      );
      const theirs = reviews.find(
        (r) =>
          r.bookingId === s.booking_id &&
          r.authorId === s.other_id &&
          r.recipientId === userId &&
          !r.propertyId,
      );
      return {
        bookingId: s.booking_id,
        checkIn: s.check_in,
        checkOut: s.check_out,
        listing: {
          id: s.property_id,
          title: s.title,
          city: s.city,
          state: s.state,
          country: s.country,
          latitude: s.latitude,
          longitude: s.longitude,
          coverImage: s.cover_image,
        },
        host: s.other_id
          ? {
              id: s.other_id,
              name: displayName(s.other_first, s.other_last),
              photoUrl: s.other_photo,
            }
          : null,
        myNote: mine ? this.toNote(mine, s, true) : null,
        hostNote: theirs ? this.toNote(theirs, s, false) : null,
        photos: photos
          .filter((p) => p.bookingId === s.booking_id)
          .map((p) => ({
            id: p.id,
            url: p.url,
            caption: p.caption,
            createdAt: p.createdAt,
          })),
        canSign: !mine,
      };
    });

    return {
      owner: {
        id: user.id,
        name: user.preferredName?.trim() || user.firstName?.trim() || null,
      },
      theme: { colors: user.journalTheme?.colors ?? DEFAULT_JOURNAL_COLORS },
      entries,
    };
  }

  /** A host's guest book: the notes riders left, newest first. */
  async hostGuestBook(hostId: string) {
    const stays: StayRow[] = await this.db.query(
      `SELECT b.id AS booking_id, b.check_in_date::text AS check_in, b.check_out_date::text AS check_out,
              p.id AS property_id, p.title, p.city, p.state, p.country,
              p.latitude::float AS latitude, p.longitude::float AS longitude,
              ${COVER_SQL} AS cover_image,
              t.id AS other_id, COALESCE(NULLIF(t.preferred_name, ''), t.first_name) AS other_first,
              t.last_name AS other_last, t.profile_photo_url AS other_photo
         FROM bookings b
         JOIN properties p ON p.id = b.property_id AND p.owner_id = $1
         LEFT JOIN users t ON t.id = b.traveler_id
        WHERE b.status::text = 'completed'
        ORDER BY COALESCE(b.check_out_date, b.check_in_date, b.created_at::date) DESC
        LIMIT 300`,
      [hostId],
    );
    const reviews = await this.reviewsFor(stays.map((s) => s.booking_id));
    const entries = stays.map((s) => {
      const guest = reviews.find(
        (r) =>
          r.bookingId === s.booking_id &&
          r.authorId === s.other_id &&
          r.propertyId,
      );
      const mine = reviews.find(
        (r) =>
          r.bookingId === s.booking_id &&
          r.authorId === hostId &&
          !r.propertyId,
      );
      return {
        bookingId: s.booking_id,
        checkIn: s.check_in,
        checkOut: s.check_out,
        listing: {
          id: s.property_id,
          title: s.title,
          coverImage: s.cover_image,
        },
        guest: s.other_id
          ? {
              id: s.other_id,
              name: displayName(s.other_first, s.other_last),
              photoUrl: s.other_photo,
            }
          : null,
        guestNote: guest ? this.toNote(guest, s, false) : null,
        myNote: mine ? this.toNote(mine, s, true) : null,
        canSign: !mine,
      };
    });
    return { entries };
  }

  async setTheme(userId: string, colors: string[]) {
    const clean = colors.map((c) => c.toUpperCase());
    await this.users.update(
      { id: userId },
      { journalTheme: { colors: clean } },
    );
    return { colors: clean };
  }

  private async assertOwnStay(userId: string, bookingId: string) {
    const rows: { traveler_id: string; status: string }[] = await this.db.query(
      `SELECT traveler_id, status::text AS status FROM bookings WHERE id = $1`,
      [bookingId],
    );
    const b = rows[0];
    if (!b) throw new NotFoundException('Stay not found');
    if (b.traveler_id !== userId) {
      throw new ForbiddenException('You can only add photos to your own stays');
    }
    if (!['completed', 'confirmed'].includes(b.status)) {
      throw new BadRequestException(
        'Photos can be added once the stay is booked',
      );
    }
  }

  async addPhoto(userId: string, dto: AddJournalPhotoDto) {
    await this.assertOwnStay(userId, dto.bookingId);
    const count = await this.photos.count({
      where: { userId, bookingId: dto.bookingId },
    });
    if (count >= MAX_PHOTOS_PER_STAY) {
      throw new BadRequestException(
        `A stay can hold up to ${MAX_PHOTOS_PER_STAY} photos`,
      );
    }
    const saved = await this.photos.save(
      this.photos.create({
        userId,
        bookingId: dto.bookingId,
        url: dto.url,
        caption: dto.caption?.trim() || null,
      }),
    );
    return {
      id: saved.id,
      url: saved.url,
      caption: saved.caption,
      createdAt: saved.createdAt,
    };
  }

  async removePhoto(userId: string, photoId: string) {
    const photo = await this.photos.findOne({ where: { id: photoId } });
    if (!photo) throw new NotFoundException('Photo not found');
    if (photo.userId !== userId) {
      throw new ForbiddenException('You can only remove your own photos');
    }
    await this.photos.delete(photo.id);
  }
}
