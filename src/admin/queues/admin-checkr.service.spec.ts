import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { AdminAuditLog } from '../audit/audit-log.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminCheckrService } from './admin-checkr.service';

describe('AdminCheckrService (integration)', () => {
  let ds: DataSource;
  let users: Repository<User>;
  let audit: Repository<AdminAuditLog>;
  let service: AdminCheckrService;
  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad03';
  const TEST_EMAIL = `checkr-${Date.now()}@example.com`;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [User, Role, UserRole, AdminAuditLog],
      synchronize: false,
    });
    await ds.initialize();
    users = ds.getRepository(User);
    audit = ds.getRepository(AdminAuditLog);
    service = new AdminCheckrService(users, new AuditLogService(audit));
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await users.delete({ email: TEST_EMAIL });
    await audit.delete({ targetType: 'user', action: 'admin.checkr.approve' });
    await audit.delete({ targetType: 'user', action: 'admin.checkr.reject' });
  });

  async function seed(status: 'pending' | 'consider' = 'pending') {
    const user = await users.save(
      users.create({
        email: TEST_EMAIL,
        passwordHash: 'x',
        suspended: false,
        checkrReportId: 'rpt_123',
        checkrStatus: status,
      }),
    );
    // Ensure the seeded user has a 'host' role so the queue's host-only filter includes them
    const roleRepo = ds.getRepository(Role);
    const userRoleRepo = ds.getRepository(UserRole);
    let hostRole = await roleRepo.findOne({ where: { name: 'host' } });
    if (!hostRole) {
      hostRole = await roleRepo.save(roleRepo.create({ name: 'host' }));
    }
    const existing = await userRoleRepo.findOne({
      where: { userId: user.id, roleId: hostRole.id },
    });
    if (!existing) {
      await userRoleRepo.save(
        userRoleRepo.create({ userId: user.id, roleId: hostRole.id }),
      );
    }
    return user;
  }

  it('approve flips checkr_status to clear + audit log', async () => {
    const user = await seed();
    await service.approve(user.id, ADMIN_ID, '127.0.0.1');
    const updated = await users.findOneByOrFail({ id: user.id });
    expect(updated.checkrStatus).toBe('clear');
    const logs = await audit.find({
      where: { action: 'admin.checkr.approve', targetId: user.id },
    });
    expect(logs.length).toBe(1);
  });

  it('reject with FCRA confirm sets status=suspended, suspended=true, audit log has payload', async () => {
    const user = await seed();
    await service.reject(
      user.id,
      'Adverse criminal history',
      true,
      ADMIN_ID,
      null,
    );
    const updated = await users.findOneByOrFail({ id: user.id });
    expect(updated.checkrStatus).toBe('suspended');
    expect(updated.suspended).toBe(true);
    const logs = await audit.find({
      where: { action: 'admin.checkr.reject', targetId: user.id },
    });
    expect(logs.length).toBe(1);
    expect(logs[0].reason).toBe('Adverse criminal history');
    expect(
      (logs[0].payload as { fcra_pre_adverse_notified: boolean })
        .fcra_pre_adverse_notified,
    ).toBe(true);
  });

  it('reject WITHOUT FCRA confirm throws 400', async () => {
    const user = await seed();
    await expect(
      service.reject(user.id, 'bad', false, ADMIN_ID, null),
    ).rejects.toThrow(/FCRA/i);
  });

  it('queue filters to pending+consider by default and returns only hosts', async () => {
    await seed('pending');
    const res = await service.queue({});
    const found = res.data.find((r) => r.email === TEST_EMAIL);
    expect(found).toBeTruthy();
    expect(['pending', 'consider']).toContain(found?.checkr_status);
  });

  it('throws NotFound on missing user', async () => {
    await expect(
      service.approve('00000000-0000-0000-0000-000000000099', ADMIN_ID, null),
    ).rejects.toThrow(/not found/i);
  });
});
