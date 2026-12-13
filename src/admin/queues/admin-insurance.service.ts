import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BusinessProfile,
  InsuranceVerificationStatus,
} from '../../modules/business-profile/entities/business-profile.entity';
import { User } from '../../users/entities/user.entity';
import { BusinessHost } from '../../modules/business-host/entities/business-host.entity';
import { AuditLogService } from '../audit/audit-log.service';

export interface InsuranceVerificationRow {
  businessProfileId: string;
  userId: string;
  userEmail: string | null;
  userFirstName: string | null;
  userLastName: string | null;
  businessName: string | null;
  insuranceDocumentKey: string | null;
  insuranceCompany: string | null;
  insurancePolicyNumber: string | null;
  status: InsuranceVerificationStatus;
  submittedAt: Date | null;
  /**
   * The outcome of the last review. Without these the Rejected tab shows a
   * status and nothing else, so the operator has to go to the audit log to
   * find out what the host was told was wrong.
   */
  /** Approval date only — `insurance_verified_at` is cleared on rejection, and
   *  there is no column that records when a rejection happened. */
  reviewedAt: Date | null;
  reviewedByAdminId: string | null;
  reviewedByEmail: string | null;
  rejectionReason: string | null;
  /** False when the host is relying on RideJoy's cover rather than their own. */
  hasOwnInsurance: boolean | null;
}

@Injectable()
export class AdminInsuranceService {
  constructor(
    @InjectRepository(BusinessProfile)
    private readonly profiles: Repository<BusinessProfile>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditLogService,
  ) {}

  /**
   * Lists host insurance submissions awaiting review — those that have an
   * uploaded document and aren't approved yet (defaults to `pending`).
   *
   * Keyset-paginated on `bp.id` (stable, non-null; `profile_submitted_at` is
   * nullable so it can't anchor the cursor). The opaque `cursor` is the base64
   * of the last row's id; `next_cursor` is null when the page is the last one.
   */
  async queue(
    statuses: InsuranceVerificationStatus[] = ['pending'],
    cursor?: string,
    limit = 50,
    search?: string,
  ): Promise<{
    data: InsuranceVerificationRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const qb = this.profiles
      .createQueryBuilder('bp')
      .leftJoin(User, 'u', 'u.id = bp.user_id')
      // The business/property name is captured on business_hosts during
      // onboarding; bp.business_name exists but is never written to.
      .leftJoin(BusinessHost, 'bh', 'bh.user_id = bp.user_id')
      // Admin ids are user ids, so the reviewer resolves out of the same table.
      .leftJoin(User, 'rev', 'rev.id = bp.insurance_reviewed_by_admin_id')
      .select([
        'bp.id AS "businessProfileId"',
        'bp.user_id AS "userId"',
        'u.email AS "userEmail"',
        'u.first_name AS "userFirstName"',
        'u.last_name AS "userLastName"',
        'COALESCE(bh.business_name, bp.business_name) AS "businessName"',
        'bp.insurance_document_key AS "insuranceDocumentKey"',
        'bp.insurance_company AS "insuranceCompany"',
        'bp.insurance_policy_number AS "insurancePolicyNumber"',
        'bp.insurance_verification_status AS status',
        'bp.profile_submitted_at AS "submittedAt"',
        'bp.insurance_verified_at AS "reviewedAt"',
        'bp.insurance_reviewed_by_admin_id AS "reviewedByAdminId"',
        'rev.email AS "reviewedByEmail"',
        'bp.insurance_rejection_reason AS "rejectionReason"',
        'bp.has_own_insurance AS "hasOwnInsurance"',
      ])
      .where('bp.insurance_document_key IS NOT NULL')
      .andWhere('bp.insurance_verification_status IN (:...statuses)', {
        statuses,
      })
      .orderBy('bp.profile_submitted_at', 'DESC', 'NULLS LAST')
      .addOrderBy('bp.id', 'DESC')
      .limit(limit + 1);

    const term = search?.trim();
    if (term) {
      qb.andWhere(
        `(u.email ILIKE :term OR u.first_name ILIKE :term OR u.last_name ILIKE :term
          OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE :term
          OR bp.business_name ILIKE :term OR bh.business_name ILIKE :term)`,
        { term: `%${term}%` },
      );
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    if (cursor) {
      const [ts, id] = Buffer.from(cursor, 'base64')
        .toString('utf8')
        .split('|');
      qb.andWhere(
        "(COALESCE(bp.profile_submitted_at, 'epoch'::timestamp), bp.id) < (COALESCE(CAST(:ts AS timestamp), 'epoch'::timestamp), CAST(:id AS uuid))",
        { ts: ts || null, id },
      );
    }

    const rows = await qb.getRawMany<InsuranceVerificationRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    const next_cursor = hasMore
      ? Buffer.from(
          `${last.submittedAt ? new Date(last.submittedAt).toISOString() : ''}|${last.businessProfileId}`,
        ).toString('base64')
      : null;
    return { data, next_cursor, total };
  }

  async approve(
    businessProfileId: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const profile = await this.profiles.findOne({
      where: { id: businessProfileId },
    });
    if (!profile) {
      throw new NotFoundException(
        `Business profile ${businessProfileId} not found`,
      );
    }
    await this.profiles.update(
      { id: businessProfileId },
      {
        insuranceVerificationStatus: InsuranceVerificationStatus.approved,
        insuranceVerifiedAt: new Date(),
        insuranceReviewedByAdminId: adminUserId,
        insuranceRejectionReason: null,
      },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.insurance_verification.approve',
      targetType: 'business_profile',
      targetId: businessProfileId,
      ipAddress: ipAddress ?? undefined,
    });
  }

  async reject(
    businessProfileId: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const profile = await this.profiles.findOne({
      where: { id: businessProfileId },
    });
    if (!profile) {
      throw new NotFoundException(
        `Business profile ${businessProfileId} not found`,
      );
    }
    await this.profiles.update(
      { id: businessProfileId },
      {
        insuranceVerificationStatus: InsuranceVerificationStatus.rejected,
        insuranceVerifiedAt: null,
        insuranceReviewedByAdminId: adminUserId,
        insuranceRejectionReason: reason,
      },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.insurance_verification.reject',
      targetType: 'business_profile',
      targetId: businessProfileId,
      reason,
      ipAddress: ipAddress ?? undefined,
    });
  }
}
