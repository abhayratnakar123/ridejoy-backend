import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/entities/user-role.entity';
import { Role } from '../users/entities/role.entity';
import {
  AccountDeletedBy,
  AccountDeletionLog,
} from './entities/account-deletion-log.entity';

export interface RecordDeletionOptions {
  deletedBy?: AccountDeletedBy;
  deletedByAdminId?: string | null;
  reason?: string | null;
  /**
   * When the deletion runs inside a transaction, pass its EntityManager so the
   * log row is written on the same connection and rolls back with it.
   */
  manager?: EntityManager;
}

// Sensitive columns we never copy into the audit snapshot.
const SNAPSHOT_OMIT = new Set([
  'passwordHash',
  'stripeConnectAccountId',
  'stripeCustomerId',
  'idNumber',
  'idDocumentUrl',
  'idDocumentFrontUrl',
  'idDocumentBackUrl',
  'idDocumentFrontKey',
  'idDocumentBackKey',
  'userRoles',
  'travelerProfile',
]);

@Injectable()
export class AccountDeletionLogService {
  private readonly logger = new Logger(AccountDeletionLogService.name);

  constructor(
    @InjectRepository(AccountDeletionLog)
    private readonly repo: Repository<AccountDeletionLog>,
  ) {}

  /**
   * Snapshots a user into the audit log. Call this BEFORE the user row is
   * deleted. Pass `manager` when inside a deletion transaction so the log
   * shares the transaction's fate.
   */
  async record(
    user: User,
    options: RecordDeletionOptions = {},
  ): Promise<void> {
    const manager = options.manager;
    const roles = await this.loadRoleNames(user.id, manager);

    const log = this.repo.create({
      userId: user.id,
      email: user.email ?? null,
      phone: user.phone ?? null,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      hostType: user.hostType ?? null,
      roles: roles.length ? roles : null,
      accountCreatedAt: user.createdAt ?? null,
      deletedBy: options.deletedBy ?? AccountDeletedBy.self,
      deletedByAdminId: options.deletedByAdminId ?? null,
      reason: options.reason ?? null,
      snapshot: this.buildSnapshot(user),
    });

    if (manager) {
      await manager.save(AccountDeletionLog, log);
    } else {
      await this.repo.save(log);
    }
    this.logger.log(
      `Account deletion logged for user ${user.id} (${user.email ?? 'no email'})`,
    );
  }

  private async loadRoleNames(
    userId: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    const repo = manager
      ? manager.getRepository(UserRole)
      : this.repo.manager.getRepository(UserRole);
    const rows = await repo
      .createQueryBuilder('ur')
      .innerJoin(Role, 'role', 'role.id = ur.role_id')
      .where('ur.user_id = :userId', { userId })
      .select('role.name', 'name')
      .getRawMany<{ name: string }>();
    return rows.map((r) => r.name);
  }

  private buildSnapshot(user: User): Record<string, unknown> {
    const snapshot: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(user)) {
      if (SNAPSHOT_OMIT.has(key)) continue;
      if (value === undefined) continue;
      snapshot[key] = value;
    }
    return snapshot;
  }
}
