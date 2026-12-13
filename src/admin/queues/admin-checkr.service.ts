import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, CheckrStatus } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { ListCheckrQueryDto } from './dto/list-checkr.query.dto';

export interface CheckrRow {
  id: string;
  email: string | null;
  checkr_report_id: string | null;
  checkr_status: CheckrStatus | null;
  updated_at: Date | null;
  /**
   * When the host authorised the check. Rejecting one is an FCRA adverse
   * action, and the reviewer attests to the pre-adverse notice in the reject
   * dialog — they need to see the consent that made the check lawful first.
   */
  background_check_consented_at: Date | null;
  /** Checkr's own state for the latest report, which `checkr_status` mirrors
   *  and can therefore drift from. */
  report_status: string | null;
  /** Checkr's verdict — `clear`, `consider`. Null until the report completes. */
  report_result: string | null;
  report_initiated_at: Date | null;
  /** The only completion date there is: `users` has no `checkr_completed_at`. */
  report_completed_at: Date | null;
}

/**
 * The latest Checkr report per user.
 *
 * Raw SQL rather than a query-builder subquery because `DISTINCT ON` has no
 * builder equivalent, and because keeping `checkr_reports` out of the entity
 * graph lets this service run against the trimmed DataSource its spec builds.
 */
const LATEST_REPORT_SQL = `(
  SELECT DISTINCT ON (r.user_id)
    r.user_id, r.status, r.result, r.initiated_at, r.completed_at
  FROM checkr_reports r
  ORDER BY r.user_id, r.initiated_at DESC
)`;

@Injectable()
export class AdminCheckrService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditLogService,
  ) {}

  async queue(
    q: ListCheckrQueryDto,
  ): Promise<{ data: CheckrRow[]; next_cursor: string | null; total: number }> {
    const limit = q.limit ?? 50;
    const statuses = (
      q.status && q.status.length > 0 ? q.status : ['pending', 'consider']
    ) as CheckrStatus[];

    const qb = this.users
      .createQueryBuilder('u')
      .select([
        'u.id AS id',
        'u.email AS email',
        'u.checkr_report_id AS "checkr_report_id"',
        'u.checkr_status AS "checkr_status"',
        'u.updated_at AS "updated_at"',
        'u.background_check_consented_at AS "background_check_consented_at"',
        'cr.status AS "report_status"',
        'cr.result AS "report_result"',
        'cr.initiated_at AS "report_initiated_at"',
        'cr.completed_at AS "report_completed_at"',
      ])
      .leftJoin(LATEST_REPORT_SQL, 'cr', 'cr.user_id = u.id')
      .innerJoin('u.userRoles', 'ur')
      .innerJoin('ur.role', 'r')
      .where('r.name IN (:...roles)', { roles: ['host', 'both'] })
      .andWhere('u.checkr_status IS NOT NULL')
      .andWhere('u.checkr_status IN (:...statuses)', { statuses })
      .orderBy('u.updated_at', 'DESC', 'NULLS LAST')
      .addOrderBy('u.id', 'DESC')
      .limit(limit + 1);

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    if (q.cursor) {
      const [ts, id] = Buffer.from(q.cursor, 'base64')
        .toString('utf8')
        .split('|');
      qb.andWhere(
        "(COALESCE(u.updated_at, 'epoch'::timestamp), u.id) < (COALESCE(CAST(:ts AS timestamp), 'epoch'::timestamp), CAST(:id AS uuid))",
        { ts: ts || null, id },
      );
    }

    const rows = await qb.getRawMany<CheckrRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? Buffer.from(
          `${data[data.length - 1].updated_at?.toISOString() ?? ''}|${data[data.length - 1].id}`,
        ).toString('base64')
      : null;
    return { data, next_cursor, total };
  }

  async approve(
    userId: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException(`User ${userId} not found`);
    await this.users.update({ id: userId }, { checkrStatus: 'clear' });
    await this.audit.write({
      adminUserId,
      action: 'admin.checkr.approve',
      targetType: 'user',
      targetId: userId,
      ipAddress: ipAddress ?? undefined,
    });
  }

  async reject(
    userId: string,
    reason: string,
    fcraPreAdverseNotified: boolean,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    if (!fcraPreAdverseNotified) {
      throw new BadRequestException(
        'FCRA pre-adverse-action workflow must be completed before rejecting',
      );
    }
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException(`User ${userId} not found`);
    await this.users.update(
      { id: userId },
      {
        checkrStatus: 'suspended',
        suspended: true,
      },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.checkr.reject',
      targetType: 'user',
      targetId: userId,
      reason,
      payload: { fcra_pre_adverse_notified: true },
      ipAddress: ipAddress ?? undefined,
    });
  }
}
