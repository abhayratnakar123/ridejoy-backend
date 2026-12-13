import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Conversation } from '../messaging/entities/conversation.entity';
import { Message } from '../messaging/entities/message.entity';
import type { MessagingService } from '../messaging/messaging.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/entities/role.entity';
import { UserRole } from '../users/entities/user-role.entity';
import { TravelerProfile } from '../modules/traveler-profile/entities/traveler-profile.entity';
import { StayMemory } from '../memories/entities/stay-memory.entity';
import { AdminAuditLog } from '../admin/audit/audit-log.entity';
import { AuditLogService } from '../admin/audit/audit-log.service';
import { AdminReportsService } from '../admin/queues/admin-reports.service';
import type { AdminUsersService } from '../admin/users/admin-users.service';
import { Report } from './entities/report.entity';
import { ReportsService } from './reports.service';

/**
 * Covers the message-report path end to end against a real database: filing a
 * report on a chat message, then loading it back through the admin detail view
 * with its surrounding thread.
 */
describe('ReportsService → AdminReportsService.detail (integration)', () => {
  let ds: DataSource;
  let reports: Repository<Report>;
  let messages: Repository<Message>;
  let conversations: Repository<Conversation>;
  let users: Repository<User>;
  let audit: Repository<AdminAuditLog>;
  let service: ReportsService;
  let admin: AdminReportsService;

  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad04';
  const TRAVELER = `rs-traveler-${Date.now()}@example.com`;
  const HOST = `rs-host-${Date.now()}@example.com`;

  let travelerId: string;
  let hostId: string;
  let conversationId: string;
  /** Oldest → newest, 25 messages alternating sides. */
  let sent: Message[];

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [
        Report,
        User,
        Role,
        UserRole,
        AdminAuditLog,
        Conversation,
        Message,
        TravelerProfile,
        // Both services now resolve reel reports against stay_memories.
        StayMemory,
      ],
      synchronize: false,
    });
    await ds.initialize();
    reports = ds.getRepository(Report);
    messages = ds.getRepository(Message);
    conversations = ds.getRepository(Conversation);
    users = ds.getRepository(User);
    audit = ds.getRepository(AdminAuditLog);

    const traveler = await users.save(
      users.create({ email: TRAVELER, passwordHash: 'x', suspended: false }),
    );
    const host = await users.save(
      users.create({ email: HOST, passwordHash: 'x', suspended: false }),
    );
    travelerId = traveler.id;
    hostId = host.id;

    const convo = await conversations.save(
      conversations.create({ travelerId, hostId, status: 'active' }),
    );
    conversationId = convo.id;

    // Distinct, increasing timestamps — the window is ordered by created_at, so
    // rows sharing a millisecond would make the assertions non-deterministic.
    const base = Date.now() - 60_000;
    sent = await messages.save(
      Array.from({ length: 25 }, (_, i) =>
        messages.create({
          conversationId,
          senderId: i % 2 === 0 ? travelerId : hostId,
          senderSide: i % 2 === 0 ? 'traveler' : 'host',
          type: 'text',
          body: `msg-${i}`,
          createdAt: new Date(base + i * 1000),
        }),
      ),
    );

    // resolveAccess is the existing chat participant check; stubbed so this
    // spec does not have to construct the whole messaging dependency graph.
    const messaging = {
      resolveAccess: () => Promise.resolve({}),
    } as unknown as MessagingService;

    service = new ReportsService(
      reports,
      messages,
      users,
      ds.getRepository(StayMemory),
      messaging,
    );
    admin = new AdminReportsService(
      reports,
      messages,
      conversations,
      users,
      ds.getRepository(StayMemory),
      new AuditLogService(audit),
      { suspend: () => Promise.resolve() } as unknown as AdminUsersService,
    );
    // Connecting and seeding 25 messages comfortably exceeds Jest's 5s default.
  }, 60_000);

  afterAll(async () => {
    await reports.delete({ conversationId });
    await messages.delete({ conversationId });
    await conversations.delete({ id: conversationId });
    await users.delete({ email: TRAVELER });
    await users.delete({ email: HOST });
    await audit.delete({ targetType: 'report' });
    await ds.destroy();
  }, 60_000);

  beforeEach(() => reports.delete({ conversationId }).then(() => undefined));

  it('derives the reported user and conversation from the message', async () => {
    // msg-13 was sent by the host; the traveler reports it.
    const report = await service.create(travelerId, {
      messageId: sent[13].id,
      category: 'harassment',
      body: 'Abusive language',
    });

    expect(report.reportedUserId).toBe(hostId);
    expect(report.reporterId).toBe(travelerId);
    expect(report.conversationId).toBe(conversationId);
    expect(report.status).toBe('open');
  });

  it('refuses to report your own message', async () => {
    // msg-12 was sent by the traveler themselves.
    await expect(
      service.create(travelerId, {
        messageId: sent[12].id,
        category: 'other',
        body: 'oops',
      }),
    ).rejects.toThrow(/cannot report yourself/i);
  });

  it('filing the same report twice returns the original, not a duplicate', async () => {
    const first = await service.create(travelerId, {
      messageId: sent[13].id,
      category: 'harassment',
      body: 'Abusive language',
    });
    const second = await service.create(travelerId, {
      messageId: sent[13].id,
      category: 'harassment',
      body: 'Abusive language again',
    });

    expect(second.id).toBe(first.id);
    expect(await reports.count({ where: { conversationId } })).toBe(1);
  });

  it('detail centres the window on the reported message', async () => {
    const report = await service.create(travelerId, {
      messageId: sent[13].id,
      category: 'harassment',
      body: 'Abusive language',
    });

    const detail = await admin.detail(report.id);
    const bodies = detail.thread.map((m) => m.body);

    // 10 before (msg-3..12) + the anchor (msg-13) + 10 after (msg-14..23).
    expect(bodies).toEqual([
      ...Array.from({ length: 10 }, (_, i) => `msg-${i + 3}`),
      'msg-13',
      ...Array.from({ length: 10 }, (_, i) => `msg-${i + 14}`),
    ]);

    const flagged = detail.thread.filter((m) => m.is_reported);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].body).toBe('msg-13');
    expect(detail.reported.email).toBe(HOST);
    expect(detail.reporter.email).toBe(TRAVELER);
  });

  it('detail truncates the window at the start of the thread', async () => {
    const report = await service.create(travelerId, {
      messageId: sent[1].id,
      category: 'safety',
      body: 'Early message',
    });

    const detail = await admin.detail(report.id);
    // Only msg-0 precedes it, so the window starts there rather than padding.
    expect(detail.thread[0].body).toBe('msg-0');
    expect(detail.thread.map((m) => m.body)).toContain('msg-1');
    expect(detail.thread).toHaveLength(12); // msg-0, anchor, msg-2..11
  });
});
