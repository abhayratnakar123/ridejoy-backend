import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  resolveActivity,
  type ActivityEntry,
} from '../dashboard/audit-activity';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { AdminGuard } from '../auth/admin.guard';
import { AdminAuditLog } from './audit-log.entity';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

class AuditLogQueryDto {
  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsUUID()
  admin_user_id?: string;

  @IsOptional()
  @IsString()
  target_type?: string;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}

@Controller('admin/audit-log')
@UseGuards(AdminGuard)
export class AdminAuditLogController {
  constructor(
    @InjectRepository(AdminAuditLog)
    private readonly repo: Repository<AdminAuditLog>,
    private readonly dataSource: DataSource,
  ) {}

  @Get()
  async list(@Query() q: AuditLogQueryDto): Promise<{
    data: ActivityEntry[];
    next_cursor: string | null;
    total: number;
  }> {
    const limit = q.limit ?? 50;

    const qb = this.repo
      .createQueryBuilder('a')
      .orderBy('a.created_at', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .limit(limit + 1);

    if (q.action) {
      qb.andWhere('a.action = :action', { action: q.action });
    }

    if (q.admin_user_id) {
      qb.andWhere('a.admin_user_id = :adminUserId', {
        adminUserId: q.admin_user_id,
      });
    }

    if (q.target_type) {
      qb.andWhere('a.target_type = :targetType', { targetType: q.target_type });
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    const cursor = decodeCursor(q.cursor);
    if (cursor) {
      qb.andWhere(
        '(a.created_at, a.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts: cursor.ts, id: cursor.id },
      );
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].createdAt, data[data.length - 1].id)
      : null;

    // Resolve target ids to names here rather than in the client: only the API
    // can join across users/listings/parks, and the raw ids are meaningless in
    // the UI. Same resolver the dashboard activity feed uses.
    return {
      data: await resolveActivity(this.dataSource, data),
      next_cursor,
      total,
    };
  }
}
