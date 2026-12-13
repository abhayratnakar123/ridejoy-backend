import { NotFoundException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { MessagingRealtime } from '../../messaging/messaging.realtime';
import { RefreshToken } from '../../modules/auth/entities/refresh-token.entity';
import { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminUsersService } from './admin-users.service';

/**
 * Covers what suspension has to do beyond flipping the flag: kill the stored
 * refresh tokens and kick any live socket. The listing queries are raw SQL and
 * belong in an e2e test against a real database, not here.
 */
describe('AdminUsersService.suspend', () => {
  const USER_ID = '00000000-0000-0000-0000-0000000000a1';
  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad01';

  let users: { findOne: jest.Mock };
  let audit: { write: jest.Mock };
  let realtime: { disconnectUser: jest.Mock };
  let managerUpdate: jest.Mock;
  let transaction: jest.Mock;
  let dataSource: DataSource;
  let service: AdminUsersService;

  const repo = () => ({}) as never;

  /** Every `manager.update(Entity, criteria, patch)` call made inside the transaction. */
  const updateCalls = () =>
    managerUpdate.mock.calls as [
      unknown,
      Record<string, unknown>,
      Record<string, unknown>,
    ][];

  beforeEach(() => {
    users = { findOne: jest.fn().mockResolvedValue({ id: USER_ID }) };
    audit = { write: jest.fn().mockResolvedValue(undefined) };
    realtime = { disconnectUser: jest.fn() };
    managerUpdate = jest.fn().mockResolvedValue({ affected: 2 });
    transaction = jest.fn(
      async (cb: (mgr: { update: jest.Mock }) => Promise<unknown>) =>
        cb({ update: managerUpdate }),
    );

    dataSource = { transaction } as unknown as DataSource;

    service = new AdminUsersService(
      users as never,
      repo(),
      repo(),
      repo(),
      repo(),
      audit as unknown as AuditLogService,
      dataSource,
      realtime as unknown as MessagingRealtime,
      {} as never,
    );
  });

  // The reason is stored on the user, not just in the audit log: support needs
  // to answer "why am I locked out?" without an admin digging through history.
  it('sets the suspended flag and records the reason', async () => {
    await service.suspend(USER_ID, 'spam', ADMIN_ID, '1.2.3.4');

    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: USER_ID },
      { suspended: true, suspendedReason: 'spam' },
    );
  });

  it('revokes every live refresh token for that user', async () => {
    await service.suspend(USER_ID, 'spam', ADMIN_ID, '1.2.3.4');

    const call = updateCalls().find((c) => c[0] === RefreshToken);
    expect(call).toBeDefined();
    const [, criteria, patch] = call!;
    // Already-revoked rows are left alone so the original revocation time —
    // which is audit evidence — is not overwritten.
    expect(criteria).toEqual({ userId: USER_ID, revokedAt: IsNull() });
    expect(patch.revokedAt).toBeInstanceOf(Date);
  });

  // Both writes in one transaction: a suspended user whose tokens survived
  // would silently regain every old session the moment they were unsuspended.
  it('flags and revokes inside a single transaction', async () => {
    await service.suspend(USER_ID, 'spam', ADMIN_ID, '1.2.3.4');

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(managerUpdate).toHaveBeenCalledTimes(2);
  });

  it('kicks the user off any live socket', async () => {
    await service.suspend(USER_ID, 'spam', ADMIN_ID, '1.2.3.4');

    expect(realtime.disconnectUser).toHaveBeenCalledWith(
      USER_ID,
      'Account suspended',
    );
  });

  // The DB write is what actually locks the account — realtime is a courtesy.
  it('still suspends when the socket disconnect throws', async () => {
    realtime.disconnectUser.mockImplementation(() => {
      throw new Error('no adapter');
    });

    await expect(
      service.suspend(USER_ID, 'spam', ADMIN_ID, '1.2.3.4'),
    ).resolves.toBeUndefined();

    expect(managerUpdate).toHaveBeenCalledTimes(2);
    expect(audit.write).toHaveBeenCalled();
  });

  it('writes an audit entry', async () => {
    await service.suspend(USER_ID, 'spam', ADMIN_ID, '1.2.3.4');

    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserId: ADMIN_ID,
        action: 'admin.user.suspend',
        targetType: 'user',
        targetId: USER_ID,
        reason: 'spam',
      }),
    );
  });

  it('touches nothing for an unknown user', async () => {
    users.findOne.mockResolvedValue(null);

    await expect(
      service.suspend(USER_ID, 'spam', ADMIN_ID, null),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(transaction).not.toHaveBeenCalled();
    expect(realtime.disconnectUser).not.toHaveBeenCalled();
    expect(audit.write).not.toHaveBeenCalled();
  });
});

/**
 * The guards around a permanent delete. What the delete itself removes is raw
 * SQL against the real schema and is checked against a database, not here.
 */
describe('AdminUsersService.eraseUser', () => {
  const USER_ID = '00000000-0000-0000-0000-0000000000b1';
  const ADMIN_ID = '00000000-0000-0000-0000-00000000ad01';

  let users: { findOne: jest.Mock };
  let audit: { write: jest.Mock };
  let erasure: { preview: jest.Mock; erase: jest.Mock };
  let service: AdminUsersService;

  const userWith = (patch: Record<string, unknown>) =>
    users.findOne.mockResolvedValue({
      id: USER_ID,
      suspended: true,
      erasedAt: null,
      userRoles: [{ role: { name: 'traveler' } }],
      ...patch,
    });

  beforeEach(() => {
    users = { findOne: jest.fn() };
    audit = { write: jest.fn().mockResolvedValue(undefined) };
    erasure = {
      preview: jest.fn().mockResolvedValue({
        blockers: [],
        deletes: [{ label: 'Favorites', count: 2 }],
        keeps: [{ label: 'Bookings', count: 1 }],
      }),
      erase: jest.fn().mockResolvedValue(undefined),
    };
    service = new AdminUsersService(
      users as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      audit as unknown as AuditLogService,
      {} as DataSource,
      {} as MessagingRealtime,
      erasure as never,
    );
  });

  it('deletes a suspended user and audits what went', async () => {
    userWith({});
    await service.eraseUser(USER_ID, 'fraud', ADMIN_ID, '1.2.3.4');

    expect(erasure.erase).toHaveBeenCalledWith(USER_ID, {
      deletedBy: 'admin',
      deletedByAdminId: ADMIN_ID,
      reason: 'fraud',
    });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.user.erase',
        targetId: USER_ID,
        reason: 'fraud',
        payload: {
          deleted: [{ label: 'Favorites', count: 2 }],
          kept: [{ label: 'Bookings', count: 1 }],
        },
      }),
    );
  });

  it('refuses an account that is not suspended', async () => {
    userWith({ suspended: false });
    await expect(service.eraseUser(USER_ID, 'x', ADMIN_ID, null)).rejects.toThrow(
      'Suspend the account',
    );
    expect(erasure.erase).not.toHaveBeenCalled();
  });

  it('refuses an admin account', async () => {
    userWith({ userRoles: [{ role: { name: 'admin' } }] });
    await expect(service.eraseUser(USER_ID, 'x', ADMIN_ID, null)).rejects.toThrow(
      'Admin accounts',
    );
    expect(erasure.erase).not.toHaveBeenCalled();
  });

  it('refuses an account that is already deleted', async () => {
    userWith({ erasedAt: new Date() });
    await expect(service.eraseUser(USER_ID, 'x', ADMIN_ID, null)).rejects.toThrow(
      'already been deleted',
    );
  });

  it('does not audit a delete that failed', async () => {
    userWith({});
    erasure.erase.mockRejectedValue(new Error('blocked'));
    await expect(service.eraseUser(USER_ID, 'x', ADMIN_ID, null)).rejects.toThrow('blocked');
    expect(audit.write).not.toHaveBeenCalled();
  });

  it('marks a live account as not eligible in the preview', async () => {
    userWith({ suspended: false });
    const preview = await service.erasurePreview(USER_ID);
    expect(preview.eligible).toBe(false);
    expect(preview.ineligibleReason).toMatch(/Suspend/);
  });

  it('marks a blocked account as not eligible in the preview', async () => {
    userWith({});
    erasure.preview.mockResolvedValue({
      blockers: [{ code: 'active_bookings', label: 'Upcoming or active bookings', count: 1 }],
      deletes: [],
      keeps: [],
    });
    const preview = await service.erasurePreview(USER_ID);
    expect(preview.eligible).toBe(false);
    expect(preview.ineligibleReason).toBeNull();
  });
});
