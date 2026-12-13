import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { AdminAuditLog } from './audit-log.entity';
import { AuditLogService } from './audit-log.service';

describe('AuditLogService (integration)', () => {
  let ds: DataSource;
  let repo: Repository<AdminAuditLog>;
  let service: AuditLogService;
  const TEST_ADMIN_ID = '00000000-0000-0000-0000-00000000a001';

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [AdminAuditLog],
      synchronize: false,
    });
    await ds.initialize();
    repo = ds.getRepository(AdminAuditLog);
    service = new AuditLogService(repo);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await repo.delete({ action: 'test.action' });
  });

  it('writes a log entry with all fields', async () => {
    await service.write({
      adminUserId: TEST_ADMIN_ID,
      action: 'test.action',
      targetType: 'user',
      targetId: 'u123',
      payload: { foo: 'bar' },
      reason: 'because',
      ipAddress: '127.0.0.1',
    });
    const rows = await repo.find({ where: { action: 'test.action' } });
    expect(rows).toHaveLength(1);
    expect(rows[0].adminUserId).toBe(TEST_ADMIN_ID);
    expect(rows[0].targetType).toBe('user');
    expect(rows[0].targetId).toBe('u123');
    expect((rows[0].payload as { foo: string }).foo).toBe('bar');
    expect(rows[0].reason).toBe('because');
    expect(rows[0].ipAddress).toBe('127.0.0.1');
  });

  it('writes with only required fields + fills nulls', async () => {
    await service.write({
      adminUserId: TEST_ADMIN_ID,
      action: 'test.action',
    });
    const rows = await repo.find({ where: { action: 'test.action' } });
    expect(rows).toHaveLength(1);
    expect(rows[0].targetType).toBeNull();
    expect(rows[0].targetId).toBeNull();
    expect(rows[0].payload).toBeNull();
    expect(rows[0].reason).toBeNull();
    expect(rows[0].ipAddress).toBeNull();
  });
});
