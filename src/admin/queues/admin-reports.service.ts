import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThan, Not, Repository } from 'typeorm';
import {
  MemoryMedia,
  MemoryStatus,
  StayMemory,
} from '../../memories/entities/stay-memory.entity';
import { Conversation } from '../../messaging/entities/conversation.entity';
import { Message } from '../../messaging/entities/message.entity';
import {
  Report,
  ReportResolution,
  ReportStatus,
} from '../../reports/entities/report.entity';
import { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminUsersService } from '../users/admin-users.service';
import { ListReportsQueryDto } from './dto/list-reports.query.dto';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

/** How much thread to show either side of the reported message. */
const CONTEXT_WINDOW = 10;

export interface ReportRow {
  id: string;
  reporter_id: string;
  reporter_email: string | null;
  reported_user_id: string;
  reported_email: string | null;
  booking_id: string | null;
  message_id: string | null;
  memory_id: string | null;
  category: string;
  status: string;
  created_at: Date;
}

/** The reported reel, as the review screen needs it: playable, attributed, and
 *  carrying enough signal to judge without leaving the page. */
export interface ReportedReel {
  id: string;
  caption: string | null;
  media: MemoryMedia[];
  status: string;
  like_count: number;
  created_at: Date;
  author: { id: string; email: string | null; name: string | null };
  /** Other reports filed against this same reel, so a pile-on is visible. */
  other_report_count: number;
}

/**
 * What has already passed between these two, excluding the report in hand.
 *
 * A second complaint from the same reporter about the same person reads one
 * way if they are a repeat offender and the opposite way if the reporter is
 * working through a grudge — and nothing on this screen said which.
 */
export interface ReportHistory {
  /** Other reports naming the reported user. */
  against_reported: number;
  /** Other reports the reported user has filed themselves. */
  filed_by_reported: number;
  /** Other reports the reporter has filed against anyone. */
  filed_by_reporter: number;
  /** Other reports naming the reporter. */
  against_reporter: number;
  /** Other reports by this same reporter against this same person. */
  between_parties: number;
}

export interface ReportThreadMessage {
  id: string;
  sender_id: string | null;
  sender_side: string;
  type: string;
  body: string | null;
  attachment_url: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  deleted_at: Date | null;
  created_at: Date;
  /** True for the single message the report was filed against. */
  is_reported: boolean;
}

@Injectable()
export class AdminReportsService {
  constructor(
    @InjectRepository(Report) private readonly reports: Repository<Report>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(StayMemory)
    private readonly memories: Repository<StayMemory>,
    private readonly audit: AuditLogService,
    private readonly adminUsers: AdminUsersService,
  ) {}

  async queue(
    q: ListReportsQueryDto,
  ): Promise<{ data: ReportRow[]; next_cursor: string | null; total: number }> {
    const limit = q.limit ?? 50;
    const statuses = (
      q.status && q.status.length > 0 ? q.status : ['open', 'in_review']
    ) as ReportStatus[];

    const qb = this.reports
      .createQueryBuilder('r')
      .leftJoin(User, 'reporter', 'reporter.id = r.reporter_id')
      .leftJoin(User, 'reported', 'reported.id = r.reported_user_id')
      .select([
        'r.id AS id',
        'r.reporter_id AS reporter_id',
        'reporter.email AS reporter_email',
        'r.reported_user_id AS reported_user_id',
        'reported.email AS reported_email',
        'r.booking_id AS booking_id',
        'r.message_id AS message_id',
        'r.memory_id AS memory_id',
        'r.category AS category',
        'r.status AS status',
        'r.created_at AS created_at',
      ])
      .where('r.status IN (:...statuses)', { statuses })
      .orderBy('r.created_at', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .limit(limit + 1);

    // Target is derived from which id column is set rather than stored, so
    // there is no second field that can drift out of step with the ids.
    if (q.userId) {
      qb.andWhere('(r.reporter_id = :userId OR r.reported_user_id = :userId)', {
        userId: q.userId,
      });
    }

    if (q.target === 'reel') qb.andWhere('r.memory_id IS NOT NULL');
    if (q.target === 'message') qb.andWhere('r.message_id IS NOT NULL');
    if (q.target === 'user') {
      qb.andWhere('r.memory_id IS NULL AND r.message_id IS NULL');
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    const cursor = decodeCursor(q.cursor);
    if (cursor) {
      qb.andWhere(
        '(r.created_at, r.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts: cursor.ts, id: cursor.id },
      );
    }

    const rows = await qb.getRawMany<ReportRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].created_at, data[data.length - 1].id)
      : null;
    return { data, next_cursor, total };
  }

  /**
   * Everything an admin needs to judge one report: the complaint itself, both
   * parties, the offending message surrounded by enough thread to tell abuse
   * from a line taken out of context, and — for reel reports — the video
   * itself with its author and pile-on count.
   */
  async detail(id: string) {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException(`Report ${id} not found`);

    const [reporter, reported] = await Promise.all([
      this.users.findOne({
        where: { id: report.reporterId },
        withDeleted: true,
      }),
      this.users.findOne({
        where: { id: report.reportedUserId },
        withDeleted: true,
      }),
    ]);

    const summarize = (u: User | null, fallbackId: string) => ({
      id: u?.id ?? fallbackId,
      email: u?.email ?? null,
      name:
        [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim() || null,
      suspended: u?.suspended ?? false,
      deleted: Boolean(u?.deletedAt),
    });

    return {
      ...report,
      reporter: summarize(reporter, report.reporterId),
      reported: summarize(reported, report.reportedUserId),
      thread: await this.threadWindow(report),
      reel: await this.reportedReel(report),
      history: await this.partyHistory(report),
    };
  }

  /**
   * Prior reports touching either party, counted in one pass so the five
   * figures are consistent with each other.
   */
  private async partyHistory(report: Report): Promise<ReportHistory> {
    const row = await this.reports
      .createQueryBuilder('r')
      .select(
        'COUNT(*) FILTER (WHERE r.reported_user_id = :reported)::int',
        'against_reported',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE r.reporter_id = :reported)::int',
        'filed_by_reported',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE r.reporter_id = :reporter)::int',
        'filed_by_reporter',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE r.reported_user_id = :reporter)::int',
        'against_reporter',
      )
      .addSelect(
        `COUNT(*) FILTER (
           WHERE r.reporter_id = :reporter AND r.reported_user_id = :reported
         )::int`,
        'between_parties',
      )
      .where('r.id <> :id', { id: report.id })
      .andWhere(
        `(r.reporter_id IN (:reporter, :reported)
          OR r.reported_user_id IN (:reporter, :reported))`,
      )
      .setParameters({
        reporter: report.reporterId,
        reported: report.reportedUserId,
      })
      .getRawOne<ReportHistory>();

    return (
      row ?? {
        against_reported: 0,
        filed_by_reported: 0,
        filed_by_reporter: 0,
        against_reporter: 0,
        between_parties: 0,
      }
    );
  }

  /**
   * The reel under review, or null for non-reel reports.
   *
   * `media` is returned verbatim — the admin panel plays the actual clip, since
   * no summary of a video is enough to decide a takedown. Already-removed reels
   * are still returned (with their status) so the reviewer can see what was
   * pulled and restore it if the removal was wrong.
   */
  private async reportedReel(report: Report): Promise<ReportedReel | null> {
    if (!report.memoryId) return null;

    const memory = await this.memories.findOne({
      where: { id: report.memoryId },
    });
    // FK is ON DELETE SET NULL, so a populated memory_id normally means the row
    // exists; null-guard anyway rather than 500 the whole review screen.
    if (!memory) return null;

    const [author, otherReportCount] = await Promise.all([
      this.users.findOne({ where: { id: memory.authorId }, withDeleted: true }),
      this.reports.count({
        where: { memoryId: report.memoryId, id: Not(report.id) },
      }),
    ]);

    return {
      id: memory.id,
      caption: memory.caption,
      media: memory.media,
      status: memory.status,
      like_count: memory.likeCount,
      created_at: memory.createdAt,
      author: {
        id: memory.authorId,
        email: author?.email ?? null,
        name:
          [author?.firstName, author?.lastName]
            .filter(Boolean)
            .join(' ')
            .trim() || null,
      },
      other_report_count: otherReportCount,
    };
  }

  /**
   * The reported message plus `CONTEXT_WINDOW` messages either side of it.
   * Returned oldest-first so the admin UI can render it like a chat log.
   *
   * Soft-deleted messages are included on purpose: a user deleting the message
   * after being reported is exactly the case the queue exists for, and the row
   * carries `deleted_at` so the UI can mark it.
   */
  private async threadWindow(report: Report): Promise<ReportThreadMessage[]> {
    if (!report.conversationId) return [];

    const anchor = report.messageId
      ? await this.messages.findOne({ where: { id: report.messageId } })
      : null;

    const mark = (m: Message): ReportThreadMessage => ({
      id: m.id,
      sender_id: m.senderId,
      sender_side: m.senderSide,
      type: m.type,
      body: m.body,
      attachment_url: m.attachmentUrl,
      file_name: m.fileName,
      file_size: m.fileSize,
      mime_type: m.mimeType,
      deleted_at: m.deletedAt,
      created_at: m.createdAt,
      is_reported: m.id === report.messageId,
    });

    // No anchor (user-level report, or the message was hard-deleted): fall back
    // to the tail of the thread so there is still something to review.
    if (!anchor) {
      const tail = await this.messages.find({
        where: { conversationId: report.conversationId },
        order: { createdAt: 'DESC' },
        take: CONTEXT_WINDOW * 2,
      });
      return tail.reverse().map(mark);
    }

    // Excluding the anchor by id as well as by timestamp is not belt-and-braces:
    // Postgres stores `timestamp` to microseconds and a JS Date only holds
    // milliseconds, so `anchor.createdAt` read back is a truncated value and
    // `MoreThan` matched the anchor row itself. The flagged message rendered
    // twice, on the one screen where message order decides the outcome, and
    // React saw a duplicate key.
    const [before, after] = await Promise.all([
      this.messages.find({
        where: {
          conversationId: report.conversationId,
          createdAt: LessThan(anchor.createdAt),
          id: Not(anchor.id),
        },
        order: { createdAt: 'DESC' },
        take: CONTEXT_WINDOW,
      }),
      this.messages.find({
        where: {
          conversationId: report.conversationId,
          createdAt: MoreThan(anchor.createdAt),
          id: Not(anchor.id),
        },
        order: { createdAt: 'ASC' },
        take: CONTEXT_WINDOW,
      }),
    ]);

    return [...before.reverse(), anchor, ...after].map(mark);
  }

  async claim(
    id: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException(`Report ${id} not found`);
    await this.reports.update({ id }, { status: 'in_review' });
    await this.audit.write({
      adminUserId,
      action: 'admin.report.claim',
      targetType: 'report',
      targetId: id,
      ipAddress: ipAddress ?? undefined,
    });
  }

  async resolve(
    id: string,
    resolution: ReportResolution,
    adminNotes: string,
    adminUserId: string,
    ipAddress: string | null,
    removeContent = false,
  ): Promise<void> {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException(`Report ${id} not found`);

    // Takedown before anything else: it is the fastest way to stop the harm,
    // and it is reversible via restoreContent if the call turns out wrong.
    if (resolution === 'content_removed' || removeContent) {
      if (!report.memoryId) {
        throw new BadRequestException(
          'This report is not about a reel — nothing to remove',
        );
      }
      await this.setMemoryStatus(
        report.memoryId,
        'removed',
        adminNotes,
        adminUserId,
        ipAddress,
      );
    }

    // Suspend next: it is the part that actually protects users, and it owns
    // the token revocation + socket disconnect. If it throws, the report stays
    // open rather than being marked resolved against a user who is still active
    // — a stuck queue item is recoverable, a false "handled" is not.
    if (resolution === 'suspended') {
      await this.adminUsers.suspend(
        report.reportedUserId,
        adminNotes,
        adminUserId,
        ipAddress,
      );
    }

    await this.reports.update(
      { id },
      {
        status: 'resolved',
        resolution,
        adminNotes,
        resolvedAt: new Date(),
        resolvedByAdminId: adminUserId,
      },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.report.resolve',
      targetType: 'report',
      targetId: id,
      reason: adminNotes,
      payload: {
        resolution,
        reportedUserId: report.reportedUserId,
        memoryId: report.memoryId,
      },
      ipAddress: ipAddress ?? undefined,
    });
  }

  /**
   * Put a reel back after a takedown that shouldn't have happened. Leaves the
   * report's own status alone: reversing the content decision and re-opening
   * the complaint are separate calls, because they are separate judgements.
   */
  async restoreContent(
    id: string,
    adminNotes: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException(`Report ${id} not found`);
    if (!report.memoryId) {
      throw new BadRequestException('This report is not about a reel');
    }

    await this.setMemoryStatus(
      report.memoryId,
      'published',
      adminNotes,
      adminUserId,
      ipAddress,
    );
  }

  /**
   * The single place a reel's moderation status changes. Writes the admin note
   * onto the memory as well as the audit log so the reason travels with the
   * content, and records the previous status so a restore can be checked
   * against what was actually there.
   */
  private async setMemoryStatus(
    memoryId: string,
    status: MemoryStatus,
    adminNotes: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const memory = await this.memories.findOne({ where: { id: memoryId } });
    if (!memory) throw new NotFoundException(`Reel ${memoryId} not found`);

    await this.memories.update(
      { id: memoryId },
      {
        status,
        adminNotes,
        // A reel published before this feature existed can have a null
        // published_at; restoring it should not leave that hole behind.
        ...(status === 'published' && !memory.publishedAt
          ? { publishedAt: new Date() }
          : {}),
      },
    );

    await this.audit.write({
      adminUserId,
      action: status === 'removed' ? 'admin.reel.remove' : 'admin.reel.restore',
      targetType: 'memory',
      targetId: memoryId,
      reason: adminNotes,
      payload: { authorId: memory.authorId, previousStatus: memory.status },
      ipAddress: ipAddress ?? undefined,
    });
  }

  /** Closes a report without acting on the reported user. */
  async dismiss(
    id: string,
    adminNotes: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException(`Report ${id} not found`);

    await this.reports.update(
      { id },
      {
        status: 'dismissed',
        resolution: 'no_action',
        adminNotes,
        resolvedAt: new Date(),
        resolvedByAdminId: adminUserId,
      },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.report.dismiss',
      targetType: 'report',
      targetId: id,
      reason: adminNotes,
      ipAddress: ipAddress ?? undefined,
    });
  }
}
