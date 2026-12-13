import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { AdminAuditLog } from '../audit/audit-log.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminIdVerificationsService } from './admin-id-verifications.service';

describe('AdminIdVerificationsService (integration)', () => {
  let ds: DataSource;
  let verifs: Repository<IdVerification>;
  let users: Repository<User>;
  let audit: Repository<AdminAuditLog>;
  let service: AdminIdVerificationsService;
  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad02';
  const TEST_EMAIL = `idv-${Date.now()}@example.com`;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [IdVerification, User, Role, UserRole, AdminAuditLog],
      synchronize: false,
    });
    await ds.initialize();
    verifs = ds.getRepository(IdVerification);
    users = ds.getRepository(User);
    audit = ds.getRepository(AdminAuditLog);
    service = new AdminIdVerificationsService(
      verifs,
      users,
      new AuditLogService(audit),
    );
  });

  afterAll(() => ds.destroy());

  async function seed() {
    const user = await users.save(
      users.create({
        email: TEST_EMAIL,
        passwordHash: 'x',
        suspended: false,
      }),
    );
    return {
      user,
      verif: await verifs.save(
        verifs.create({
          userId: user.id,
          imageUrl: 'https://example.com/id.jpg',
          status: 'pending',
        }),
      ),
    };
  }

  beforeEach(async () => {
    await users.delete({ email: TEST_EMAIL });
    // id_verifications cascades via user_id? No FK. Delete any stray rows explicitly.
    await verifs.delete({ imageUrl: 'https://example.com/id.jpg' });
    await audit.delete({ targetType: 'id_verification' });
  });

  it('approve sets status=approved, reviewed fields, and users.id_verified=true', async () => {
    const { user, verif } = await seed();
    await service.approve(verif.id, ADMIN_ID, '127.0.0.1');
    const updated = await verifs.findOneByOrFail({ id: verif.id });
    expect(updated.status).toBe('approved');
    expect(updated.reviewedAt).toBeTruthy();
    expect(updated.reviewedByAdminId).toBe(ADMIN_ID);
    const updatedUser = await users.findOneByOrFail({ id: user.id });
    expect(updatedUser.idVerified).toBe(true);
    const logs = await audit.find({
      where: { action: 'admin.id_verification.approve' },
    });
    expect(logs.length).toBeGreaterThanOrEqual(1);
  });

  it('reject sets rejection_reason + audit log', async () => {
    const { verif } = await seed();
    await service.reject(verif.id, 'Photo blurry', ADMIN_ID, null);
    const updated = await verifs.findOneByOrFail({ id: verif.id });
    expect(updated.status).toBe('rejected');
    expect(updated.rejectionReason).toBe('Photo blurry');
    expect(updated.reviewedAt).toBeTruthy();
    const logs = await audit.find({
      where: { action: 'admin.id_verification.reject' },
    });
    expect(logs[logs.length - 1].reason).toBe('Photo blurry');
  });

  it('queue returns pending rows with user email joined', async () => {
    const { verif } = await seed();
    const res = await service.queue({});
    const found = res.data.find((r) => r.id === verif.id);
    expect(found).toBeTruthy();
    expect(found?.userEmail).toBe(TEST_EMAIL);
    expect(found?.status).toBe('pending');
  });

  it('throws NotFound on missing verification', async () => {
    await expect(
      service.approve('00000000-0000-0000-0000-000000000099', ADMIN_ID, null),
    ).rejects.toThrow(/not found/i);
  });
});
