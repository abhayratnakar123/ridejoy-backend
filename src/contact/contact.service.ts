import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EmailService } from '../services/email/email.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { ContactQuery } from './entities/contact-query.entity';
import { ContactQueryEvent } from './entities/contact-query-event.entity';
import { CreateContactQueryDto } from './dto/create-contact-query.dto';
import { CreateTravelerFeedbackDto } from './dto/create-traveler-feedback.dto';
import {
  REQUESTER_EVENT_TYPES,
  TICKET_STATUS_LABELS,
  canRequesterReply,
  lifecycleTimestamps,
  statusAfterRequesterReply,
  type TicketCategory,
  type TicketStatus,
} from './contact-ticket.constants';

export interface RequesterTicketSummary {
  id: string;
  ticketNumber: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  statusLabel: string;
  createdAt: Date;
  lastActivityAt: Date;
}

export interface RequesterTicketEvent {
  id: string;
  type: 'created' | 'reply' | 'status_changed';
  /** Who acted, as the requester should see it — support staff stay anonymous. */
  from: 'you' | 'support' | 'system';
  body: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  createdAt: Date;
}

export interface RequesterTicketDetail extends RequesterTicketSummary {
  message: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  resolvedAt: Date | null;
  closedAt: Date | null;
  canReply: boolean;
  events: RequesterTicketEvent[];
}

function toSummary(t: ContactQuery): RequesterTicketSummary {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    subject: t.subject,
    category: t.category,
    status: t.status,
    statusLabel: TICKET_STATUS_LABELS[t.status],
    createdAt: t.createdAt,
    lastActivityAt: t.lastActivityAt,
  };
}

/** Accepts `rj-1042`-style input from people typing a number they were given. */
function normalizeTicketNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

/** The requester's side of support tickets. Admin handling is `AdminContactService`. */
@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);

  constructor(
    @InjectRepository(ContactQuery)
    private readonly tickets: Repository<ContactQuery>,
    @InjectRepository(ContactQueryEvent)
    private readonly events: Repository<ContactQueryEvent>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly email: EmailService,
  ) {}

  /** Opens a ticket; `userId` links it to the signed-in requester so they can track it. */
  async create(
    dto: CreateContactQueryDto,
    userId: string | null,
  ): Promise<RequesterTicketSummary> {
    const user = userId
      ? await this.users.findOne({
          where: { id: userId },
          select: ['id', 'email'],
        })
      : null;

    // Every later ticket timestamp (replies, status changes, last activity) is
    // written from the app clock, so the opening must be too. Leaving
    // `created_at` to the database's now() puts it on a different clock whenever
    // the Node process and Postgres disagree on timezone — the columns are
    // `timestamp` without zone — and first-response times come out hours wrong.
    const now = new Date();
    const id = await this.dataSource.transaction(async (mgr) => {
      const saved = await mgr.save(
        mgr.create(ContactQuery, {
          firstName: dto.firstName,
          lastName: dto.lastName,
          phoneNumber: dto.phoneNumber,
          subject: dto.subject,
          message: dto.message,
          category: dto.category ?? 'general',
          userId: user?.id ?? null,
          email: user?.email ?? null,
          createdAt: now,
          lastActivityAt: now,
        }),
      );
      await mgr.insert(ContactQueryEvent, {
        queryId: saved.id,
        type: 'created',
        visibility: 'public',
        authorType: 'user',
        authorUserId: user?.id ?? null,
        createdAt: now,
      });
      return saved.id;
    });

    // The ticket number is a database default, so read the row back for it.
    const ticket = await this.tickets.findOneByOrFail({ id });
    await this.sendOpenedEmails(ticket);
    return toSummary(ticket);
  }

  /**
   * Saves a traveler's answers to the "help us get better" questions as a
   * ticket in the `feedback` category, so they show up in the admin contact
   * queue. Only the team is emailed: the generic "we got your ticket" note
   * would read oddly after a friendly chat, so the website thanks them instead.
   */
  async createFeedback(
    dto: CreateTravelerFeedbackDto,
    userId: string | null,
  ): Promise<{ ok: true; ticketNumber: string }> {
    const answered = dto.answers.filter((a) => a.answer.trim());
    if (!answered.length) {
      throw new BadRequestException('Please answer at least one question.');
    }
    const firstName = dto.firstName?.trim() || '';
    const email = dto.email.trim().toLowerCase();
    const message = answered
      .map((a) => `${a.question.trim()}\n${a.answer.trim()}`)
      .join('\n\n');
    const now = new Date();
    const id = await this.dataSource.transaction(async (mgr) => {
      const saved = await mgr.save(
        mgr.create(ContactQuery, {
          firstName: firstName || email,
          lastName: '',
          phoneNumber: '',
          subject: `Traveler chat — ${firstName || email}`,
          message,
          category: 'feedback',
          userId,
          email,
          createdAt: now,
          lastActivityAt: now,
        }),
      );
      await mgr.insert(ContactQueryEvent, {
        queryId: saved.id,
        type: 'created',
        visibility: 'public',
        authorType: 'user',
        authorUserId: userId,
        createdAt: now,
      });
      return saved.id;
    });
    const t = await this.tickets.findOneByOrFail({ id });
    try {
      await this.email.sendSupportTicketNotification({
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        message: t.message,
        category: t.category,
        name: firstName,
        phoneNumber: '',
        email,
      });
    } catch (e) {
      this.logger.warn(
        `Email for feedback ${t.ticketNumber} failed: ${(e as Error)?.message}`,
      );
    }
    return { ok: true, ticketNumber: t.ticketNumber };
  }

  /** Best effort — a mail failure must never fail or undo the ticket. */
  private async sendOpenedEmails(t: ContactQuery): Promise<void> {
    const data = {
      ticketNumber: t.ticketNumber,
      subject: t.subject,
      message: t.message,
      category: t.category,
      name: [t.firstName, t.lastName].filter(Boolean).join(' ').trim(),
      phoneNumber: t.phoneNumber,
      email: t.email,
    };
    const sends: Promise<void>[] = [
      this.email.sendSupportTicketNotification(data),
    ];
    if (t.email)
      sends.push(this.email.sendSupportTicketReceived(t.email, data));
    const results = await Promise.allSettled(sends);
    for (const r of results) {
      if (r.status === 'rejected') {
        this.logger.warn(
          `Email for ticket ${t.ticketNumber} failed: ${(r.reason as Error)?.message}`,
        );
      }
    }
  }

  async listMine(userId: string): Promise<RequesterTicketSummary[]> {
    const rows = await this.tickets.find({
      where: { userId },
      order: { lastActivityAt: 'DESC' },
      take: 100,
    });
    return rows.map(toSummary);
  }

  async getMine(
    userId: string,
    ticketNumber: string,
  ): Promise<RequesterTicketDetail> {
    return this.toDetail(await this.findMine(userId, ticketNumber));
  }

  async reply(
    userId: string,
    ticketNumber: string,
    body: string,
  ): Promise<RequesterTicketDetail> {
    const ticket = await this.findMine(userId, ticketNumber);
    if (!canRequesterReply(ticket.status)) {
      throw new BadRequestException(
        'This ticket is closed. Please open a new ticket if you still need help.',
      );
    }
    const text = body.trim();
    if (!text) throw new BadRequestException('Reply cannot be empty');

    const next = statusAfterRequesterReply(
      ticket.status,
      Boolean(ticket.assignedToAdminId),
    );
    let at = Date.now();
    const stamp = () => new Date(at++);

    await this.dataSource.transaction(async (mgr) => {
      await mgr.insert(ContactQueryEvent, {
        queryId: ticket.id,
        type: 'reply',
        visibility: 'public',
        authorType: 'user',
        authorUserId: userId,
        body: text,
        createdAt: stamp(),
      });
      const now = stamp();
      if (next !== ticket.status) {
        await mgr.insert(ContactQueryEvent, {
          queryId: ticket.id,
          type: 'status_changed',
          visibility: 'public',
          authorType: 'system',
          fromValue: ticket.status,
          toValue: next,
          createdAt: now,
        });
      }
      await mgr.update(ContactQuery, ticket.id, {
        lastActivityAt: now,
        ...(next !== ticket.status
          ? { status: next, ...lifecycleTimestamps(next, now) }
          : {}),
      });
    });

    return this.getMine(userId, ticket.ticketNumber);
  }

  private async findMine(
    userId: string,
    ticketNumber: string,
  ): Promise<ContactQuery> {
    const ticket = await this.tickets.findOne({
      where: { ticketNumber: normalizeTicketNumber(ticketNumber), userId },
    });
    // Same 404 whether the number doesn't exist or belongs to someone else.
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  private async toDetail(t: ContactQuery): Promise<RequesterTicketDetail> {
    const events = await this.events.find({
      where: {
        queryId: t.id,
        visibility: 'public',
        type: In(REQUESTER_EVENT_TYPES),
      },
      order: { createdAt: 'ASC' },
    });
    return {
      ...toSummary(t),
      message: t.message,
      firstName: t.firstName,
      lastName: t.lastName,
      phoneNumber: t.phoneNumber,
      resolvedAt: t.resolvedAt,
      closedAt: t.closedAt,
      canReply: canRequesterReply(t.status),
      events: events.map((e) => ({
        id: e.id,
        type: e.type as RequesterTicketEvent['type'],
        from:
          e.authorType === 'user'
            ? 'you'
            : e.authorType === 'admin'
              ? 'support'
              : 'system',
        body: e.body,
        fromStatus: e.fromValue,
        toStatus: e.toValue,
        createdAt: e.createdAt,
      })),
    };
  }
}
