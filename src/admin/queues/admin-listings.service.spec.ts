import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Listing } from '../../listings/entities/listing.entity';
import { AdminAuditLog } from '../audit/audit-log.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminListingsService } from './admin-listings.service';

describe('AdminListingsService (integration)', () => {
  let ds: DataSource;
  let listings: Repository<Listing>;
  let audit: Repository<AdminAuditLog>;
  let service: AdminListingsService;
  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad01';
  const HOST_ID = '00000000-0000-0000-0000-0000000000a1';

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Listing, AdminAuditLog],
      synchronize: false,
    });
    await ds.initialize();
    listings = ds.getRepository(Listing);
    audit = ds.getRepository(AdminAuditLog);
    service = new AdminListingsService(listings, new AuditLogService(audit));
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await listings.delete({ hostId: HOST_ID });
    await audit.delete({ targetType: 'listing' });
  });

  async function seed(
    status: 'pending_approval' | 'published' = 'pending_approval',
  ) {
    return listings.save(
      listings.create({
        hostId: HOST_ID,
        title: 'Test barn',
        status,
        submittedAt: new Date(),
      }),
    );
  }

  it('approve sets status=published and writes audit log', async () => {
    const row = await seed();
    await service.approve(row.id, ADMIN_ID, '127.0.0.1');
    const updated = await listings.findOneByOrFail({ id: row.id });
    expect(updated.status).toBe('published');
    const logs = await audit.find({
      where: { action: 'admin.listing.approve' },
    });
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[logs.length - 1].targetId).toBe(row.id);
  });

  it('reject sets status=rejected + admin_notes + audit log with reason', async () => {
    const row = await seed();
    await service.reject(row.id, 'Missing photos', ADMIN_ID, null);
    const updated = await listings.findOneByOrFail({ id: row.id });
    expect(updated.status).toBe('rejected');
    expect(updated.adminNotes).toBe('Missing photos');
    const logs = await audit.find({
      where: { action: 'admin.listing.reject' },
    });
    expect(logs[logs.length - 1].reason).toBe('Missing photos');
  });

  it('request-changes sets status + reason', async () => {
    const row = await seed();
    await service.requestChanges(
      row.id,
      'Needs clearer description',
      ADMIN_ID,
      null,
    );
    const updated = await listings.findOneByOrFail({ id: row.id });
    expect(updated.status).toBe('changes_requested');
    expect(updated.adminNotes).toBe('Needs clearer description');
  });

  it('unpublish works on a published listing', async () => {
    const row = await seed('published');
    await service.unpublish(row.id, 'Host requested removal', ADMIN_ID, null);
    const updated = await listings.findOneByOrFail({ id: row.id });
    expect(updated.status).toBe('unpublished');
  });

  it('queue filters to pending_approval by default and returns listings', async () => {
    await seed('pending_approval');
    await seed('published');
    const res = await service.queue({});
    expect(res.data.every((l) => l.status === 'pending_approval')).toBe(true);
    expect(res.data.length).toBeGreaterThanOrEqual(1);
  });

  it('queue filters by explicit status array', async () => {
    await seed('pending_approval');
    await seed('published');
    const res = await service.queue({ status: ['published'] });
    expect(res.data.every((l) => l.status === 'published')).toBe(true);
  });

  it('throws NotFound on missing listing', async () => {
    await expect(
      service.approve('00000000-0000-0000-0000-000000000099', ADMIN_ID, null),
    ).rejects.toThrow(/not found/i);
  });
});
