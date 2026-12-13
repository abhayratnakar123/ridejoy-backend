import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Review, ReviewStatus } from '../../reviews/entities/review.entity';
import { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface ReviewQueueQuery {
  status?: string;
  cursor?: string;
  limit?: number;
}

export interface ReviewRow {
  id: string;
  author_id: string;
  author_email: string | null;
  author_first_name: string | null;
  author_last_name: string | null;
  recipient_id: string;
  recipient_email: string | null;
  recipient_first_name: string | null;
  recipient_last_name: string | null;
  booking_id: string | null;
  rating: number;
  text: string | null;
  status: string;
  created_at: Date;
}

@Injectable()
export class AdminReviewsService {
  constructor(
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    private readonly audit: AuditLogService,
  ) {}

  async queue(
    q: ReviewQueueQuery,
  ): Promise<{ data: ReviewRow[]; next_cursor: string | null; total: number }> {
    const limit = q.limit ?? 50;
    const rawStatuses = q.status
      ? q.status.split(',').map((s) => s.trim())
      : ['pending', 'flagged'];
    const statuses = rawStatuses as ReviewStatus[];

    const qb = this.reviews
      .createQueryBuilder('r')
      .leftJoin(User, 'author', 'author.id = r.author_id')
      .leftJoin(User, 'recipient', 'recipient.id = r.recipient_id')
      .select([
        'r.id AS id',
        'r.author_id AS author_id',
        'author.email AS author_email',
        'author.first_name AS author_first_name',
        'author.last_name AS author_last_name',
        'r.recipient_id AS recipient_id',
        'recipient.email AS recipient_email',
        'recipient.first_name AS recipient_first_name',
        'recipient.last_name AS recipient_last_name',
        'r.booking_id AS booking_id',
        'r.rating AS rating',
        'r.text AS text',
        'r.status AS status',
        'r.created_at AS created_at',
      ])
      .where('r.status IN (:...statuses)', { statuses })
      .orderBy('r.created_at', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .limit(limit + 1);

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    if (q.cursor) {
      const decoded = decodeCursor(q.cursor);
      const ts = decoded?.ts;
      const id = decoded?.id;
      qb.andWhere(
        '(r.created_at, r.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts, id },
      );
    }

    const rows = await qb.getRawMany<ReviewRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].created_at, data[data.length - 1].id)
      : null;

    return { data, next_cursor, total };
  }

  async publish(
    id: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const review = await this.reviews.findOne({ where: { id } });
    if (!review) throw new NotFoundException(`Review ${id} not found`);
    await this.reviews.update(
      { id },
      { status: 'published', publishedAt: new Date() },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.review.publish',
      targetType: 'review',
      targetId: id,
      ipAddress: ipAddress ?? undefined,
    });
  }

  async unpublish(
    id: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const review = await this.reviews.findOne({ where: { id } });
    if (!review) throw new NotFoundException(`Review ${id} not found`);
    await this.reviews.update(
      { id },
      { status: 'removed', adminNotes: reason },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.review.unpublish',
      targetType: 'review',
      targetId: id,
      reason,
      ipAddress: ipAddress ?? undefined,
    });
  }

  async redact(
    id: string,
    text: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const review = await this.reviews.findOne({ where: { id } });
    if (!review) throw new NotFoundException(`Review ${id} not found`);
    await this.reviews.update({ id }, { text });
    await this.audit.write({
      adminUserId,
      action: 'admin.review.redact',
      targetType: 'review',
      targetId: id,
      ipAddress: ipAddress ?? undefined,
    });
  }

  count(statuses: ReviewStatus[]): Promise<number> {
    return this.reviews.count({ where: { status: In(statuses) } });
  }
}
