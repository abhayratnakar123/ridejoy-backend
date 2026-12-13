import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  IdVerification,
  IdVerificationStatus,
} from '../../verifications/entities/id-verification.entity';
import { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { ListIdVerificationsQueryDto } from './dto/list-id-verifications.query.dto';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface IdVerificationRow {
  id: string;
  userId: string;
  userEmail: string;
  userFirstName: string | null;
  userLastName: string | null;
  imageUrl: string;
  backImageUrl: string | null;
  ocrName: string | null;
  status: IdVerificationStatus;
  uploadedAt: Date;
  /**
   * What the user typed in onboarding, for the reviewer to check the document
   * against. This endpoint is the one screen whose job is reading an ID, so it
   * is the one place this data belongs — `AdminUsersService` deliberately
   * strips it from every other admin payload.
   */
  idType: string | null;
  idNumber: string | null;
  dateOfBirth: string | null;
  idExpiryDate: string | null;
  /** Account age. A day-old account submitting an ID reads differently. */
  accountCreatedAt: Date | null;
  /**
   * Set once this row has been decided. A `re_uploaded` row carries the reason
   * it was knocked back before, because a re-submission overwrites the
   * existing row rather than inserting a new one.
   */
  rejectionReason: string | null;
  reviewedAt: Date | null;
  /** Earlier submissions by the same user, if the row was ever re-inserted. */
  priorAttempts: number;
  /** Why the most recent earlier submission was rejected, when there was one. */
  priorRejectionReason: string | null;
}

@Injectable()
export class AdminIdVerificationsService {
  constructor(
    @InjectRepository(IdVerification)
    private readonly verifs: Repository<IdVerification>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditLogService,
  ) {}

  async queue(q: ListIdVerificationsQueryDto): Promise<{
    data: IdVerificationRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const limit = q.limit ?? 50;
    const statuses = (
      q.status && q.status.length > 0 ? q.status : ['pending']
    ) as IdVerificationStatus[];

    const qb = this.verifs
      .createQueryBuilder('v')
      .leftJoin(User, 'u', 'u.id = v.user_id')
      .select([
        'v.id AS id',
        'v.user_id AS "userId"',
        'u.email AS "userEmail"',
        'u.first_name AS "userFirstName"',
        'u.last_name AS "userLastName"',
        'v.image_url AS "imageUrl"',
        'u.id_document_back_url AS "backImageUrl"',
        'v.ocr_name AS "ocrName"',
        'v.status AS status',
        'v.uploaded_at AS "uploadedAt"',
        'u.id_type AS "idType"',
        'u.id_number AS "idNumber"',
        'u.date_of_birth AS "dateOfBirth"',
        'u.id_expiry_date AS "idExpiryDate"',
        'u.created_at AS "accountCreatedAt"',
        'v.rejection_reason AS "rejectionReason"',
        'v.reviewed_at AS "reviewedAt"',
        `(SELECT COUNT(*)::int FROM id_verifications p
            WHERE p.user_id = v.user_id AND p.uploaded_at < v.uploaded_at) AS "priorAttempts"`,
        `(SELECT p.rejection_reason FROM id_verifications p
            WHERE p.user_id = v.user_id AND p.uploaded_at < v.uploaded_at
              AND p.rejection_reason IS NOT NULL
            ORDER BY p.uploaded_at DESC LIMIT 1) AS "priorRejectionReason"`,
      ])
      .where('v.status IN (:...statuses)', { statuses })
      .orderBy('v.uploaded_at', 'DESC')
      .addOrderBy('v.id', 'DESC')
      .limit(limit + 1);

    if (q.userId) qb.andWhere('v.user_id = :userId', { userId: q.userId });

    const search = q.q?.trim();
    if (search) {
      qb.andWhere(
        `(u.email ILIKE :search OR u.first_name ILIKE :search OR u.last_name ILIKE :search
          OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE :search)`,
        { search: `%${search}%` },
      );
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    if (q.cursor) {
      const decoded = decodeCursor(q.cursor);
      const uploadedAt = decoded?.ts;
      const id = decoded?.id;
      qb.andWhere(
        '(v.uploaded_at, v.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts: uploadedAt, id },
      );
    }

    const rows = await qb.getRawMany<IdVerificationRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].uploadedAt, data[data.length - 1].id)
      : null;
    return { data, next_cursor, total };
  }

  async approve(
    id: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const verif = await this.verifs.findOne({ where: { id } });
    if (!verif) throw new NotFoundException(`Id verification ${id} not found`);
    const now = new Date();
    await this.verifs.update(
      { id },
      {
        status: 'approved',
        reviewedAt: now,
        reviewedByAdminId: adminUserId,
      },
    );
    await this.users.update(
      { id: verif.userId },
      { idVerified: true, idVerifiedAt: now },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.id_verification.approve',
      targetType: 'id_verification',
      targetId: id,
      ipAddress: ipAddress ?? undefined,
    });
  }

  async reject(
    id: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const verif = await this.verifs.findOne({ where: { id } });
    if (!verif) throw new NotFoundException(`Id verification ${id} not found`);
    await this.verifs.update(
      { id },
      {
        status: 'rejected',
        reviewedAt: new Date(),
        reviewedByAdminId: adminUserId,
        rejectionReason: reason,
      },
    );
    await this.users.update(
      { id: verif.userId },
      { idVerified: false, idVerifiedAt: null },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.id_verification.reject',
      targetType: 'id_verification',
      targetId: id,
      reason,
      ipAddress: ipAddress ?? undefined,
    });
  }
}
