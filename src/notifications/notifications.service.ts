import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { isImportantPushType } from '../services/push/push-types';
import { ListNotificationsQueryDto } from './dto/list-notifications.query.dto';

/** What `PushService` hands over: the same title/body/routing data it pushes. */
export interface NotificationInput {
  title: string;
  body: string;
  data?: Record<string, string | null | undefined>;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid column throws on anything else, so ids off the payload are checked. */
const asUuid = (value: string | null | undefined): string | null =>
  value && UUID_RE.test(value) ? value : null;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly repo: Repository<Notification>,
  ) {}

  // ─── Writing (called by PushService) ──────────────────────────────────────

  /**
   * Stores one inbox row for `userId`. Best-effort: an inbox failure must never
   * stop the push, so this logs and returns null instead of throwing.
   *
   * Chat is coalesced per conversation. Ten messages in a row are one line in
   * the inbox ("new message from X", newest text), not ten — an unread row for
   * the same conversation is refreshed in place and moves back to the top.
   */
  async record(
    userId: string,
    input: NotificationInput,
  ): Promise<Notification | null> {
    try {
      const data = this.cleanData(input.data);
      // A push with no routing payload (an admin notice) is still worth
      // listing; it just opens nothing specific.
      const type = (data?.type ?? 'general').slice(0, 64);

      const role =
        data?.role === 'host' || data?.role === 'traveler' ? data.role : null;
      const conversationId = asUuid(data?.conversationId);
      const bookingId = asUuid(data?.bookingId);

      if (data && conversationId && type.endsWith('_new_message')) {
        const unread = await this.repo.findOne({
          where: { userId, type, conversationId, readAt: IsNull() },
        });
        if (unread) {
          await this.repo.update({ id: unread.id }, {
            title: input.title,
            body: input.body,
            data,
            link: data.link ?? null,
            createdAt: () => 'now()',
          } as never);
          return this.repo.findOneOrFail({ where: { id: unread.id } });
        }
      }

      return await this.repo.save(
        this.repo.create({
          userId,
          role,
          type,
          title: input.title.slice(0, 200),
          body: input.body,
          bookingId,
          conversationId,
          link: data?.link?.slice(0, 500) ?? null,
          data,
          isImportant: isImportantPushType(type),
        }),
      );
    } catch (err) {
      this.logger.error(
        `Failed to record notification for user ${userId}`,
        err as Error,
      );
      return null;
    }
  }

  /** Drops empty values and coerces the rest, matching what FCM would carry. */
  private cleanData(
    data: NotificationInput['data'],
  ): Record<string, string> | null {
    if (!data) return null;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value === null || value === undefined || value === '') continue;
      out[key] = String(value);
    }
    return Object.keys(out).length > 0 ? out : null;
  }

  // ─── Reading ──────────────────────────────────────────────────────────────

  async list(userId: string, query: ListNotificationsQueryDto) {
    const limit = query.limit ?? 20;

    const qb = this.repo
      .createQueryBuilder('n')
      .where('n.userId = :userId', { userId })
      .orderBy('n.createdAt', 'DESC')
      .take(limit + 1);

    // A role-less notice belongs to both inboxes.
    if (query.role) {
      qb.andWhere('(n.role = :role OR n.role IS NULL)', { role: query.role });
    }
    if (query.unreadOnly) qb.andWhere('n.readAt IS NULL');
    if (query.important) qb.andWhere('n.isImportant = true');
    if (query.before) {
      qb.andWhere('n.createdAt < :before', { before: new Date(query.before) });
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: page.map((n) => this.toDto(n)),
      hasMore,
      nextCursor: hasMore
        ? (page[page.length - 1]?.createdAt.toISOString() ?? null)
        : null,
    };
  }

  /**
   * Badge totals. `host` and `traveler` include role-less notices, so they can
   * exceed the sum of the two — `total` is the true count of unread rows.
   */
  async unreadCount(userId: string) {
    const row = await this.repo
      .createQueryBuilder('n')
      .select('COUNT(*)', 'total')
      .addSelect(
        `COUNT(*) FILTER (WHERE n.role = 'host' OR n.role IS NULL)`,
        'host',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE n.role = 'traveler' OR n.role IS NULL)`,
        'traveler',
      )
      .addSelect('COUNT(*) FILTER (WHERE n.is_important = true)', 'important')
      .where('n.userId = :userId', { userId })
      .andWhere('n.readAt IS NULL')
      .getRawOne<{
        total: string;
        host: string;
        traveler: string;
        important: string;
      }>();

    return {
      total: Number(row?.total ?? 0),
      host: Number(row?.host ?? 0),
      traveler: Number(row?.traveler ?? 0),
      important: Number(row?.important ?? 0),
    };
  }

  // ─── Read state ───────────────────────────────────────────────────────────

  async markRead(userId: string, id: string) {
    // Scoped to the owner: another user's id reads as "not found", not "forbidden".
    const notification = await this.repo.findOne({ where: { id, userId } });
    if (!notification) throw new NotFoundException('Notification not found');

    if (!notification.readAt) {
      notification.readAt = new Date();
      await this.repo.update({ id }, { readAt: notification.readAt });
    }
    return this.toDto(notification);
  }

  async markAllRead(userId: string, role?: 'host' | 'traveler') {
    const qb = this.repo
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: new Date() })
      .where('user_id = :userId', { userId })
      .andWhere('read_at IS NULL');
    if (role) {
      qb.andWhere('(role = :role OR role IS NULL)', { role });
    }
    const res = await qb.execute();
    return { updated: res.affected ?? 0 };
  }

  /**
   * Opening a chat reads its notification too — otherwise the inbox keeps
   * showing "new message" for a thread the user is already caught up on.
   */
  async markConversationRead(userId: string, conversationId: string) {
    await this.repo.update(
      { userId, conversationId, readAt: IsNull() },
      { readAt: new Date() },
    );
  }

  private toDto(n: Notification) {
    return {
      id: n.id,
      type: n.type,
      role: n.role,
      title: n.title,
      body: n.body,
      bookingId: n.bookingId,
      conversationId: n.conversationId,
      link: n.link,
      data: n.data,
      isImportant: n.isImportant,
      isRead: n.readAt !== null,
      readAt: n.readAt,
      createdAt: n.createdAt,
    };
  }
}
