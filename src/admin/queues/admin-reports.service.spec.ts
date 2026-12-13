import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Report } from '../../reports/entities/report.entity';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
// Registered only to satisfy User's inverse relation — TypeORM refuses to build
// metadata for User without it.
import { TravelerProfile } from '../../modules/traveler-profile/entities/traveler-profile.entity';
import { Conversation } from '../../messaging/entities/conversation.entity';
import { Message } from '../../messaging/entities/message.entity';
import { StayMemory } from '../../memories/entities/stay-memory.entity';
import { AdminAuditLog } from '../audit/audit-log.entity';
import { AuditLogService } from '../audit/audit-log.service';
import type { AdminUsersService } from '../users/admin-users.service';
import { AdminReportsService } from './admin-reports.service';

describe('AdminReportsService (integration)', () => {
  let ds: DataSource;
  let reports: Repository<Report>;
  let users: Repository<User>;
  let audit: Repository<AdminAuditLog>;
  let service: AdminReportsService;
  /** Records the (userId, reason) the resolve path forwards to suspension. */
  let suspendCalls: Array<{ id: string; reason: string }>;
  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad04';
  const TEST_REPORTER = `reporter-${Date.now()}@example.com`;
  const TEST_REPORTED = `reported-${Date.now()}@example.com`;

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
        // Reel reports resolve their video out of stay_memories.
        StayMemory,
      ],
      synchronize: false,
    });
    await ds.initialize();
    reports = ds.getRepository(Report);
    users = ds.getRepository(User);
    audit = ds.getRepository(AdminAuditLog);

    // Suspension itself is covered by admin-users.service.spec; here we only
    // care that resolving as 'suspended' delegates to it with the right user.
    const adminUsers = {
      suspend: (id: string, reason: string) => {
        suspendCalls.push({ id, reason });
        return Promise.resolve();
      },
    } as unknown as AdminUsersService;

    service = new AdminReportsService(
      reports,
      ds.getRepository(Message),
      ds.getRepository(Conversation),
      users,
      ds.getRepository(StayMemory),
      new AuditLogService(audit),
      adminUsers,
    );
  });

  afterAll(() => ds.destroy());

  async function seed() {
    const reporter = await users.save(
      users.create({
        email: TEST_REPORTER,
        passwordHash: 'x',
        suspended: false,
      }),
    );
    const reported = await users.save(
      users.create({
        email: TEST_REPORTED,
        passwordHash: 'x',
        suspended: false,
      }),
    );
    return {
      reporter,
      reported,
      report: await reports.save(
        reports.create({
          reporterId: reporter.id,
          reportedUserId: reported.id,
          category: 'harassment',
          body: 'Test report body',
          status: 'open',
        }),
      ),
    };
  }

  beforeEach(async () => {
    suspendCalls = [];
    await users.delete({ email: TEST_REPORTER });
    await users.delete({ email: TEST_REPORTED });
    await reports.delete({ body: 'Test report body' });
    await audit.delete({ targetType: 'report' });
  });

  it('claim sets status=in_review + audit log', async () => {
    const { report } = await seed();
    await service.claim(report.id, ADMIN_ID, '127.0.0.1');
    const updated = await reports.findOneByOrFail({ id: report.id });
    expect(updated.status).toBe('in_review');
    const logs = await audit.find({
      where: { action: 'admin.report.claim', targetId: report.id },
    });
    expect(logs.length).toBe(1);
  });

  it('resolve sets status + resolution + resolved_at + resolved_by + audit payload', async () => {
    const { report } = await seed();
    await service.resolve(
      report.id,
      'warned',
      'User warned; first offense',
      ADMIN_ID,
      null,
    );
    const updated = await reports.findOneByOrFail({ id: report.id });
    expect(updated.status).toBe('resolved');
    expect(updated.resolution).toBe('warned');
    expect(updated.adminNotes).toBe('User warned; first offense');
    expect(updated.resolvedByAdminId).toBe(ADMIN_ID);
    expect(updated.resolvedAt).toBeTruthy();
    const logs = await audit.find({
      where: { action: 'admin.report.resolve', targetId: report.id },
    });
    expect((logs[0].payload as { resolution: string }).resolution).toBe(
      'warned',
    );
    expect(logs[0].reason).toBe('User warned; first offense');
  });

  it('queue returns rows with reporter+reported emails joined', async () => {
    const { report } = await seed();
    const res = await service.queue({});
    const found = res.data.find((r) => r.id === report.id);
    expect(found).toBeTruthy();
    expect(found?.reporter_email).toBe(TEST_REPORTER);
    expect(found?.reported_email).toBe(TEST_REPORTED);
    expect(found?.category).toBe('harassment');
  });

  it('resolve with suspended suspends the reported user, not the reporter', async () => {
    const { report, reported } = await seed();
    await service.resolve(
      report.id,
      'suspended',
      'Repeated harassment in chat',
      ADMIN_ID,
      null,
    );
    expect(suspendCalls).toEqual([
      { id: reported.id, reason: 'Repeated harassment in chat' },
    ]);
    const updated = await reports.findOneByOrFail({ id: report.id });
    expect(updated.status).toBe('resolved');
    expect(updated.resolution).toBe('suspended');
  });

  it('resolve without suspended never touches the user', async () => {
    const { report } = await seed();
    await service.resolve(report.id, 'warned', 'First offense', ADMIN_ID, null);
    expect(suspendCalls).toEqual([]);
  });

  it('dismiss sets status=dismissed + no_action + audit log', async () => {
    const { report } = await seed();
    await service.dismiss(report.id, 'Not actionable', ADMIN_ID, null);
    const updated = await reports.findOneByOrFail({ id: report.id });
    expect(updated.status).toBe('dismissed');
    expect(updated.resolution).toBe('no_action');
    expect(suspendCalls).toEqual([]);
    const logs = await audit.find({
      where: { action: 'admin.report.dismiss', targetId: report.id },
    });
    expect(logs.length).toBe(1);
  });

  it('detail returns both parties and an empty thread for a user-level report', async () => {
    const { report } = await seed();
    const d = await service.detail(report.id);
    expect(d.reporter.email).toBe(TEST_REPORTER);
    expect(d.reported.email).toBe(TEST_REPORTED);
    expect(d.body).toBe('Test report body');
    expect(d.thread).toEqual([]);
  });

  it('throws NotFound on missing report', async () => {
    await expect(
      service.claim('00000000-0000-0000-0000-000000000099', ADMIN_ID, null),
    ).rejects.toThrow(/not found/i);
  });
});
