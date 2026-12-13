import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminAuditLog } from './audit-log.entity';

export interface AuditLogInput {
  adminUserId: string;
  action: string;
  targetType?: string;
  targetId?: string;
  payload?: unknown;
  reason?: string;
  ipAddress?: string;
}

@Injectable()
export class AuditLogService {
  constructor(
    @InjectRepository(AdminAuditLog)
    private readonly repo: Repository<AdminAuditLog>,
  ) {}

  async write(input: AuditLogInput): Promise<void> {
    await this.repo.save(
      this.repo.create({
        adminUserId: input.adminUserId,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        payload: input.payload ?? null,
        reason: input.reason ?? null,
        ipAddress: input.ipAddress ?? null,
      }),
    );
  }
}
