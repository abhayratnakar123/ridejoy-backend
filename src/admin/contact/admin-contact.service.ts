import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ContactQuery } from '../../contact/entities/contact-query.entity';
import { ContactQueryEvent } from '../../contact/entities/contact-query-event.entity';
import {
  ACTIVE_TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  lifecycleTimestamps,
  type TicketAuthorType,
  type TicketCategory,
  type TicketEventType,
  type TicketEventVisibility,
  type TicketPriority,
  type TicketStatus,
} from '../../contact/contact-ticket.constants';
import type { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminUsersService } from '../users/admin-users.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { PushService } from '../../services/push/push.service';
import {
  PushChannel,
  supportTicketPushData,
} from '../../services/push/push-types';
import {
  AdminTicketAssignDto,
  AdminTicketReplyDto,
  AdminTicketStatusDto,
  AdminTicketUpdateDto,
  ListTicketsQueryDto,
} from './dto/admin-ticket.dto';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface TicketRequester {
  userId: string | null;
  name: string;
  email: string | null;
  phone: string;
}

export interface AdminTicketRow {
  id: string;
  ticketNumber: string;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  requester: TicketRequester;
  assignee: { id: string; email: string | null } | null;
  createdAt: Date;
  lastActivityAt: Date;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
}

export interface AdminTicketEvent {
  id: string;
  type: TicketEventType;
  visibility: TicketEventVisibility;
  authorType: TicketAuthorType;
  author: { id: string; name: string; email: string | null } | null;
  body: string | null;
  fromValue: string | null;
  toValue: string | null;
  createdAt: Date;
}

export interface AdminTicketAccount {
  userId: string;
  name: string;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  roles: string[];
  status: 'active' | 'suspended' | 'deleted';
  idVerified: boolean;
  memberSince: Date;
  /**
   * The same marketplace history the user page shows. A `booking` ticket used
   * to arrive with no way to tell a first-time traveler from a host with 40
   * stays behind them without opening a second tab.
   */
  activity: TicketAccountActivity;
}

export interface TicketAccountActivity {
  bookingsAsTraveler: number;
  bookingsAsHost: number;
  listingCount: number;
  totalRevenueCents: number;
  /** Average rating received on published reviews; null when never reviewed. */
  avgRating: number | null;
  reviewCount: number;
  /** Reports naming this user, filed or received — the same figure the user page shows. */
  reportCount: number;
}

export interface AdminTicketDetail extends AdminTicketRow {
  firstName: string;
  lastName: string;
  message: string;
  /** Null for anonymous tickets — `requester` still carries what the form collected. */
  account: AdminTicketAccount | null;
  events: AdminTicketEvent[];
  /** Up to 10 other tickets from the same account or phone number. */
  otherTickets: AdminTicketRow[];
}

export type TicketSummary = Record<TicketStatus, number> & {
  /** Active tickets nobody has picked up. */
  unassigned: number;
  /** Active tickets marked urgent. */
  urgent: number;
};

function fullName(first?: string | null, last?: string | null): string {
  return [first, last].filter(Boolean).join(' ').trim();
}

function toRow(t: ContactQuery): AdminTicketRow {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    requester: {
      userId: t.userId,
      name: fullName(t.firstName, t.lastName) || '—',
      email: t.email ?? t.user?.email ?? null,
      phone: t.phoneNumber,
    },
    assignee: t.assignedToAdminId
      ? { id: t.assignedToAdminId, email: t.assignedAdmin?.email ?? null }
      : null,
    createdAt: t.createdAt,
    lastActivityAt: t.lastActivityAt,
    firstResponseAt: t.firstResponseAt,
    resolvedAt: t.resolvedAt,
    closedAt: t.closedAt,
  };
}

function toAccount(
  u: User,
  activity: TicketAccountActivity,
): AdminTicketAccount {
  return {
    userId: u.id,
    name: fullName(u.firstName, u.lastName) || '—',
    email: u.email,
    phone: u.phone,
    photoUrl: u.profilePhotoUrl,
    roles: (u.userRoles ?? [])
      .map((ur) => ur.role?.name)
      .filter((n): n is string => Boolean(n)),
    status: u.deletedAt ? 'deleted' : u.suspended ? 'suspended' : 'active',
    idVerified: u.idVerified,
    memberSince: u.createdAt,
    activity,
  };
}

function toEvent(e: ContactQueryEvent): AdminTicketEvent {
  const a = e.authorUser;
  return {
    id: e.id,
    type: e.type,
    visibility: e.visibility,
    authorType: e.authorType,
    author: a
      ? {
          id: a.id,
          name: fullName(a.firstName, a.lastName) || a.email || '—',
          email: a.email,
        }
      : null,
    body: e.body,
    fromValue: e.fromValue,
    toValue: e.toValue,
    createdAt: e.createdAt,
  };
}

/**
 * Admin side of support tickets. Every change is written to the ticket's
 * timeline; status and assignment changes also go to the admin audit log.
 * Replies and status changes the requester can see send them a push.
 */
@Injectable()
export class AdminContactService {
  private readonly logger = new Logger(AdminContactService.name);

  constructor(
    @InjectRepository(ContactQuery)
    private readonly tickets: Repository<ContactQuery>,
    @InjectRepository(ContactQueryEvent)
    private readonly events: Repository<ContactQueryEvent>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditLogService,
    private readonly push: PushService,
    private readonly adminUsers: AdminUsersService,
  ) {}

  /**
   * Most recently active first, keyset-paginated on
   * `(last_activity_at DESC, id DESC)`. The opaque `cursor` is base64 of
   * `<lastActivityAt ISO>|<id>`; `next_cursor` is null on the last page.
   */
  async list(
    q: ListTicketsQueryDto,
    adminId: string,
  ): Promise<{
    data: AdminTicketRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const limit = q.limit ?? 50;
    const qb = this.tickets
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.user', 'u')
      .leftJoinAndSelect('c.assignedAdmin', 'a')
      // Property paths, not column names: `.take()` resolves ORDER BY through
      // entity metadata once relations are joined.
      .orderBy('c.lastActivityAt', 'DESC')
      .addOrderBy('c.id', 'DESC');

    const status = q.status ?? 'active';
    if (status === 'active') {
      qb.andWhere('c.status IN (:...active)', {
        active: ACTIVE_TICKET_STATUSES,
      });
    } else if (status !== 'all') {
      qb.andWhere('c.status = :status', { status });
    }
    if (q.category)
      qb.andWhere('c.category = :category', { category: q.category });
    if (q.priority)
      qb.andWhere('c.priority = :priority', { priority: q.priority });
    if (q.assignee === 'me') {
      qb.andWhere('c.assigned_to_admin_id = :adminId', { adminId });
    } else if (q.assignee === 'unassigned') {
      qb.andWhere('c.assigned_to_admin_id IS NULL');
    }
    const search = q.q?.trim();
    if (search) {
      qb.andWhere(
        `(c.ticket_number ILIKE :search
          OR CONCAT_WS(' ', c.first_name, c.last_name) ILIKE :search
          OR c.phone_number ILIKE :search
          OR c.email ILIKE :search
          OR u.email ILIKE :search
          OR c.subject ILIKE :search)`,
        { search: `%${search}%` },
      );
    }

    // Counted before the cursor clause so it holds steady while paging.
    const total = await qb.clone().getCount();

    const cursor = decodeCursor(q.cursor);
    if (cursor) {
      qb.andWhere(
        '(c.last_activity_at, c.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts: cursor.ts, id: cursor.id },
      );
    }

    qb.take(limit + 1);
    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    const next_cursor =
      hasMore && last ? encodeCursor(last.lastActivityAt, last.id) : null;
    return { data: data.map(toRow), next_cursor, total };
  }

  async summary(): Promise<TicketSummary> {
    const byStatus = await this.tickets
      .createQueryBuilder('c')
      .select('c.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('c.status')
      .getRawMany<{ status: TicketStatus; count: number }>();
    const active = await this.tickets
      .createQueryBuilder('c')
      .select(
        'COUNT(*) FILTER (WHERE c.assigned_to_admin_id IS NULL)::int',
        'unassigned',
      )
      .addSelect("COUNT(*) FILTER (WHERE c.priority = 'urgent')::int", 'urgent')
      .where('c.status IN (:...active)', { active: ACTIVE_TICKET_STATUSES })
      .getRawOne<{ unassigned: number; urgent: number }>();

    const counts = Object.fromEntries(byStatus.map((r) => [r.status, r.count]));
    return {
      open: counts.open ?? 0,
      in_progress: counts.in_progress ?? 0,
      waiting_on_user: counts.waiting_on_user ?? 0,
      resolved: counts.resolved ?? 0,
      closed: counts.closed ?? 0,
      unassigned: active?.unassigned ?? 0,
      urgent: active?.urgent ?? 0,
    };
  }

  async detail(id: string): Promise<AdminTicketDetail> {
    const t = await this.tickets.findOne({
      where: { id },
      relations: { user: { userRoles: { role: true } }, assignedAdmin: true },
      // Keep the requester visible even after their account was soft-deleted.
      withDeleted: true,
    });
    if (!t) throw new NotFoundException(`Ticket ${id} not found`);

    const [events, others] = await Promise.all([
      this.events.find({
        where: { queryId: id },
        relations: { authorUser: true },
        order: { createdAt: 'ASC' },
        withDeleted: true,
      }),
      this.tickets
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.user', 'u')
        .leftJoinAndSelect('c.assignedAdmin', 'a')
        .where('c.id <> :id', { id })
        .andWhere(
          t.userId
            ? '(c.user_id = :userId OR c.phone_number = :phone)'
            : 'c.phone_number = :phone',
          { userId: t.userId, phone: t.phoneNumber },
        )
        .orderBy('c.createdAt', 'DESC')
        .take(10)
        .getMany(),
    ]);

    return {
      ...toRow(t),
      firstName: t.firstName,
      lastName: t.lastName,
      message: t.message,
      account: t.user
        ? toAccount(t.user, await this.accountActivity(t.user.id))
        : null,
      events: events.map(toEvent),
      otherTickets: others.map(toRow),
    };
  }

  /**
   * Borrowed from the user page rather than recounted here, so a ticket and a
   * profile can never disagree about how many bookings someone has.
   */
  private async accountActivity(
    userId: string,
  ): Promise<TicketAccountActivity> {
    const p = await this.adminUsers.profile(userId);
    return {
      bookingsAsTraveler: p.bookingsAsTraveler,
      bookingsAsHost: p.bookingsAsHost,
      listingCount: p.listingCount,
      totalRevenueCents: p.totalRevenueCents,
      avgRating: p.avgRating,
      reviewCount: p.reviewCount,
      reportCount: p.reportCount,
    };
  }

  async reply(
    id: string,
    admin: AdminJwtPayload,
    dto: AdminTicketReplyDto,
    ipAddress: string | null,
  ): Promise<void> {
    const t = await this.load(id);
    const body = dto.body.trim();
    if (!body) throw new BadRequestException('Reply cannot be empty');

    const isPublic = dto.visibility === 'public';
    const nextStatus =
      dto.status && dto.status !== t.status ? dto.status : null;
    if (isPublic && t.status === 'closed' && !nextStatus) {
      throw new BadRequestException(
        'This ticket is closed. Reopen it before replying to the requester.',
      );
    }

    let at = Date.now();
    const stamp = () => new Date(at++);

    await this.dataSource.transaction(async (mgr) => {
      const patch: Partial<ContactQuery> = {};

      // Whoever answers the requester owns the ticket, unless someone already does.
      if (isPublic && !t.assignedToAdminId) {
        patch.assignedToAdminId = admin.sub;
        await mgr.insert(ContactQueryEvent, {
          queryId: id,
          type: 'assigned',
          visibility: 'internal',
          authorType: 'admin',
          authorUserId: admin.sub,
          body: admin.email,
          toValue: admin.sub,
          createdAt: stamp(),
        });
      }

      const repliedAt = stamp();
      await mgr.insert(ContactQueryEvent, {
        queryId: id,
        type: isPublic ? 'reply' : 'note',
        visibility: dto.visibility,
        authorType: 'admin',
        authorUserId: admin.sub,
        body,
        createdAt: repliedAt,
      });
      if (isPublic) {
        patch.lastActivityAt = repliedAt;
        if (!t.firstResponseAt) patch.firstResponseAt = repliedAt;
      }

      if (nextStatus) {
        const changedAt = stamp();
        await mgr.insert(ContactQueryEvent, {
          queryId: id,
          type: 'status_changed',
          visibility: 'public',
          authorType: 'admin',
          authorUserId: admin.sub,
          fromValue: t.status,
          toValue: nextStatus,
          createdAt: changedAt,
        });
        Object.assign(patch, {
          status: nextStatus,
          lastActivityAt: changedAt,
          ...lifecycleTimestamps(nextStatus, changedAt),
        });
      }

      await mgr.update(ContactQuery, id, patch);
    });

    if (nextStatus) {
      await this.auditStatus(admin, t, nextStatus, null, ipAddress);
    }
    if (isPublic) {
      await this.notifyRequester(
        t,
        `New reply on ticket ${t.ticketNumber}`,
        body.length > 140 ? `${body.slice(0, 137)}…` : body,
      );
    } else if (nextStatus) {
      await this.notifyStatus(t, nextStatus);
    }
  }

  async setStatus(
    id: string,
    admin: AdminJwtPayload,
    dto: AdminTicketStatusDto,
    ipAddress: string | null,
  ): Promise<void> {
    const t = await this.load(id);
    if (dto.status === t.status) {
      throw new BadRequestException(`Ticket is already ${dto.status}`);
    }
    const note = dto.note?.trim() || null;
    let at = Date.now();
    const stamp = () => new Date(at++);

    await this.dataSource.transaction(async (mgr) => {
      const changedAt = stamp();
      await mgr.insert(ContactQueryEvent, {
        queryId: id,
        type: 'status_changed',
        visibility: 'public',
        authorType: 'admin',
        authorUserId: admin.sub,
        fromValue: t.status,
        toValue: dto.status,
        createdAt: changedAt,
      });
      if (note) {
        await mgr.insert(ContactQueryEvent, {
          queryId: id,
          type: 'note',
          visibility: 'internal',
          authorType: 'admin',
          authorUserId: admin.sub,
          body: note,
          createdAt: stamp(),
        });
      }
      await mgr.update(ContactQuery, id, {
        status: dto.status,
        lastActivityAt: changedAt,
        ...lifecycleTimestamps(dto.status, changedAt),
      });
    });

    await this.auditStatus(admin, t, dto.status, note, ipAddress);
    await this.notifyStatus(t, dto.status);
  }

  async assign(
    id: string,
    admin: AdminJwtPayload,
    dto: AdminTicketAssignDto,
    ipAddress: string | null,
  ): Promise<void> {
    const t = await this.load(id);
    const to = dto.assignee === 'me' ? admin.sub : null;
    if (to === t.assignedToAdminId) return;

    await this.dataSource.transaction(async (mgr) => {
      await mgr.insert(ContactQueryEvent, {
        queryId: id,
        type: 'assigned',
        visibility: 'internal',
        authorType: 'admin',
        authorUserId: admin.sub,
        body: to ? admin.email : null,
        fromValue: t.assignedToAdminId,
        toValue: to,
        createdAt: new Date(),
      });
      await mgr.update(ContactQuery, id, { assignedToAdminId: to });
    });

    await this.audit.write({
      adminUserId: admin.sub,
      action: to ? 'admin.contact.assign' : 'admin.contact.unassign',
      targetType: 'contact_ticket',
      targetId: id,
      payload: { ticketNumber: t.ticketNumber, from: t.assignedToAdminId, to },
      ipAddress: ipAddress ?? undefined,
    });
  }

  async update(
    id: string,
    admin: AdminJwtPayload,
    dto: AdminTicketUpdateDto,
  ): Promise<void> {
    const t = await this.load(id);
    const changes: Array<{
      type: TicketEventType;
      from: string;
      to: string;
    }> = [];
    const patch: Partial<ContactQuery> = {};
    if (dto.priority && dto.priority !== t.priority) {
      changes.push({
        type: 'priority_changed',
        from: t.priority,
        to: dto.priority,
      });
      patch.priority = dto.priority;
    }
    if (dto.category && dto.category !== t.category) {
      changes.push({
        type: 'category_changed',
        from: t.category,
        to: dto.category,
      });
      patch.category = dto.category;
    }
    if (changes.length === 0) return;

    let at = Date.now();
    await this.dataSource.transaction(async (mgr) => {
      for (const c of changes) {
        await mgr.insert(ContactQueryEvent, {
          queryId: id,
          type: c.type,
          visibility: 'internal',
          authorType: 'admin',
          authorUserId: admin.sub,
          fromValue: c.from,
          toValue: c.to,
          createdAt: new Date(at++),
        });
      }
      await mgr.update(ContactQuery, id, patch);
    });
  }

  private async load(id: string): Promise<ContactQuery> {
    const t = await this.tickets.findOne({ where: { id } });
    if (!t) throw new NotFoundException(`Ticket ${id} not found`);
    return t;
  }

  private async auditStatus(
    admin: AdminJwtPayload,
    t: ContactQuery,
    to: TicketStatus,
    note: string | null,
    ipAddress: string | null,
  ): Promise<void> {
    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.contact.status',
      targetType: 'contact_ticket',
      targetId: t.id,
      payload: { ticketNumber: t.ticketNumber, from: t.status, to },
      reason: note ?? undefined,
      ipAddress: ipAddress ?? undefined,
    });
  }

  private async notifyStatus(
    t: ContactQuery,
    status: TicketStatus,
  ): Promise<void> {
    await this.notifyRequester(
      t,
      `Ticket ${t.ticketNumber}: ${TICKET_STATUS_LABELS[status]}`,
      t.subject,
    );
  }

  /** Best effort — a push failure must never undo or fail the admin's action. */
  private async notifyRequester(
    t: ContactQuery,
    title: string,
    body: string,
  ): Promise<void> {
    if (!t.userId) return;
    try {
      await this.push.sendToUser(t.userId, {
        title,
        body,
        data: supportTicketPushData(t.ticketNumber),
        channel: PushChannel.default,
      });
    } catch (e) {
      this.logger.warn(
        `Push for ticket ${t.ticketNumber} failed: ${(e as Error).message}`,
      );
    }
  }
}
