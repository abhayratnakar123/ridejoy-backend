import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkPhoto } from '../../parks/entities/park-photo.entity';
import { findStateCode, isStateCodeInput, parsePlaceQuery } from '../../parks/us-states';
import { AuditLogService } from '../audit/audit-log.service';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import {
  CreateParkDto,
  NPS_CODE_PATTERN,
  ParkFieldsDto,
  RESERVED_PARK_CODES,
  UpdateParkDto,
  UpdateParkPhotoDto,
} from './dto/park.dto';

import { SYNC_NPS_PARKS_QUEUE } from '../../sync/jobs/sync-nps-parks.processor';
import { SYNC_NPS_ALERTS_QUEUE } from '../../sync/jobs/sync-nps-alerts.processor';
import { SYNC_NPS_CAMPGROUNDS_QUEUE } from '../../sync/jobs/sync-nps-campgrounds.processor';
import { SYNC_NPS_PLACES_QUEUE } from '../../sync/jobs/sync-nps-places.processor';
import { SYNC_NPS_THINGS_TO_DO_QUEUE } from '../../sync/jobs/sync-nps-things-to-do.processor';
import { SYNC_NPS_VISITOR_CENTERS_QUEUE } from '../../sync/jobs/sync-nps-visitor-centers.processor';
import { SYNC_NPS_WEBCAMS_QUEUE } from '../../sync/jobs/sync-nps-webcams.processor';
import { SYNC_NPS_BOUNDARIES_QUEUE } from '../../sync/jobs/sync-nps-boundaries.processor';
import { SYNC_OSM_TRAILS_QUEUE } from '../../sync/jobs/sync-osm-trails.processor';

const ALL_QUEUES = [
  SYNC_NPS_PARKS_QUEUE,
  SYNC_NPS_ALERTS_QUEUE,
  SYNC_NPS_CAMPGROUNDS_QUEUE,
  SYNC_NPS_PLACES_QUEUE,
  SYNC_NPS_THINGS_TO_DO_QUEUE,
  SYNC_NPS_VISITOR_CENTERS_QUEUE,
  SYNC_NPS_WEBCAMS_QUEUE,
  SYNC_NPS_BOUNDARIES_QUEUE,
  SYNC_OSM_TRAILS_QUEUE,
] as const;

/**
 * Fields the nightly NPS sync writes. Editing any of them on an NPS park
 * locks it, or the edit would be gone by morning. `hasHorseCamping` is the
 * campground sync's, which recomputes it.
 */
export const NPS_OWNED_FIELDS = [
  'fullName',
  'name',
  'designation',
  'description',
  'states',
  'location',
  'directionsInfo',
  'directionsUrl',
  'weatherInfo',
  'npsUrl',
  'operatingHours',
  'contacts',
  'entranceFees',
  'entrancePasses',
  'hasHorseActivity',
  'hasHorseCamping',
] as const satisfies readonly (keyof ParkFieldsDto)[];

/** Fields only RideJoy writes, so editing them never needs a lock. */
export const ADMIN_OWNED_FIELDS = [
  'streetAddress',
  'city',
  'xlPrimaryUrl',
  'xlSecondaryUrl',
  'xlApproved',
  'xlEditorial',
] as const satisfies readonly (keyof ParkFieldsDto)[];

/** Synced iff no photo lacks a credit and the park was updated in the last 30 days. Needs :thirtyDaysAgo. */
const SYNCED_EXPR = `
  (
    p.updated_at >= :thirtyDaysAgo
    AND NOT EXISTS (
      SELECT 1 FROM park_photos ph2
      WHERE ph2.park_id = p.id AND ph2.credit IS NULL
    )
  )
`;

export type AdminParksStatusFilter = 'synced' | 'issue' | 'archived' | 'locked' | 'manual';

export interface AdminParksListQuery {
  q?: string;
  status?: AdminParksStatusFilter;
  cursor?: string;
  limit?: number;
}

interface AdminPhotosAuditQuery {
  parkCode?: string;
  category?: 'missing_credit' | 'broken_url' | 'approved';
  cursor?: string;
  limit?: number;
}

export interface ParksListRow {
  parkCode: string;
  fullName: string;
  designation: string | null;
  states: string[];
  heroPhotoUrl: string | null;
  trailsCount: number;
  campgroundsCount: number;
  photosCount: number;
  syncStatus: 'synced' | 'issue';
  lastSyncedAt: string | null;
  /** `nps` when the nightly sync feeds this park, `manual` otherwise. */
  source: 'nps' | 'manual';
  manuallyManaged: boolean;
  archivedAt: string | null;
  /** What the public site requires before it shows the park at all. */
  published: boolean;
}

@Injectable()
export class AdminParksService {
  private readonly queues: Map<string, Queue>;

  constructor(
    @InjectQueue(SYNC_NPS_PARKS_QUEUE) private readonly q1: Queue,
    @InjectQueue(SYNC_NPS_ALERTS_QUEUE) private readonly q2: Queue,
    @InjectQueue(SYNC_NPS_CAMPGROUNDS_QUEUE) private readonly q3: Queue,
    @InjectQueue(SYNC_NPS_PLACES_QUEUE) private readonly q4: Queue,
    @InjectQueue(SYNC_NPS_THINGS_TO_DO_QUEUE) private readonly q5: Queue,
    @InjectQueue(SYNC_NPS_VISITOR_CENTERS_QUEUE) private readonly q6: Queue,
    @InjectQueue(SYNC_NPS_WEBCAMS_QUEUE) private readonly q7: Queue,
    @InjectQueue(SYNC_NPS_BOUNDARIES_QUEUE) private readonly q8: Queue,
    @InjectQueue(SYNC_OSM_TRAILS_QUEUE) private readonly q9: Queue,
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    @InjectRepository(ParkPhoto) private readonly photos: Repository<ParkPhoto>,
    private readonly audit: AuditLogService,
    private readonly cloudinary: CloudinaryService,
  ) {
    this.queues = new Map([
      [SYNC_NPS_PARKS_QUEUE, q1],
      [SYNC_NPS_ALERTS_QUEUE, q2],
      [SYNC_NPS_CAMPGROUNDS_QUEUE, q3],
      [SYNC_NPS_PLACES_QUEUE, q4],
      [SYNC_NPS_THINGS_TO_DO_QUEUE, q5],
      [SYNC_NPS_VISITOR_CENTERS_QUEUE, q6],
      [SYNC_NPS_WEBCAMS_QUEUE, q7],
      [SYNC_NPS_BOUNDARIES_QUEUE, q8],
      [SYNC_OSM_TRAILS_QUEUE, q9],
    ]);
  }

  async syncStatus() {
    const jobs = await Promise.all(
      ALL_QUEUES.map(async (name) => {
        const q = this.queues.get(name)!;
        const [completed, failed, waiting, active, lastJobs, lastFailedJobs] =
          await Promise.all([
            q.getCompletedCount(),
            q.getFailedCount(),
            q.getWaitingCount(),
            q.getActiveCount(),
            q.getJobs(['completed'], 0, 0),
            q.getJobs(['failed'], 0, 0),
          ]);
        const last = lastJobs[0];
        const lastCompletedAt = last?.finishedOn
          ? new Date(last.finishedOn).toISOString()
          : null;

        // These were all on the job objects already and thrown away, which is
        // why a failed sync showed a red "Failed" chip and nothing else — no
        // error, no duration, no idea whether it processed anything first.
        const lastFailed = lastFailedJobs[0];
        return {
          name,
          completed,
          failed,
          waiting,
          active,
          lastCompletedAt,
          lastDurationMs:
            last?.finishedOn && last?.processedOn
              ? last.finishedOn - last.processedOn
              : null,
          lastFailure: lastFailed
            ? {
                reason: lastFailed.failedReason ?? null,
                at: lastFailed.finishedOn
                  ? new Date(lastFailed.finishedOn).toISOString()
                  : null,
                attempts: lastFailed.attemptsMade ?? null,
              }
            : null,
        };
      }),
    );
    return { jobs };
  }

  async stats() {
    const startOfTodayUtc = new Date();
    startOfTodayUtc.setUTCHours(0, 0, 0, 0);
    const startOfTodayIso = startOfTodayUtc.toISOString();
    const startOfTodayMs = startOfTodayUtc.getTime();

    // 30-day cutoff for "recent updatedAt"
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [totalParks, totalPhotos, pendingTotal, pendingToday, syncedCount] =
      await Promise.all([
        this.parks.createQueryBuilder('p').where('p.archived_at IS NULL').getCount(),
        this.photos.createQueryBuilder('ph').getCount(),
        this.photos
          .createQueryBuilder('ph')
          .where('ph.credit IS NULL')
          .getCount(),
        this.photos
          .createQueryBuilder('ph')
          .where('ph.credit IS NULL')
          .andWhere('ph.created_at >= :since', { since: startOfTodayIso })
          .getCount(),
        // Parks with no NULL-credit photos AND updated_at within 30 days
        this.parks
          .createQueryBuilder('p')
          .where('p.archived_at IS NULL')
          .andWhere('p.updated_at >= :since', {
            since: thirtyDaysAgo.toISOString(),
          })
          .andWhere(
            'NOT EXISTS (SELECT 1 FROM park_photos ph WHERE ph.park_id = p.id AND ph.credit IS NULL)',
          )
          .getCount(),
      ]);

    const syncedPct =
      totalParks > 0 ? Math.round((syncedCount / totalParks) * 100) : 0;

    // Bull failure counts across all queues
    let failedTotal = 0;
    let failedToday = 0;
    for (const name of ALL_QUEUES) {
      const q = this.queues.get(name)!;
      failedTotal += await q.getFailedCount();
      // Pull recent failed jobs; using a large window to approximate "today"
      const failedJobs = await q.getJobs(['failed'], 0, 999);
      for (const job of failedJobs) {
        const ts = job.finishedOn ?? job.processedOn;
        if (ts && ts >= startOfTodayMs) failedToday += 1;
      }
    }

    return {
      totalParks,
      syncedCount,
      syncedPct,
      totalSyncJobs: ALL_QUEUES.length,
      syncIssues: { total: failedTotal, today: failedToday },
      totalPhotos,
      pendingIssues: { total: pendingTotal, today: pendingToday },
    };
  }

  /** The list's filters, shared with the bulk-edit export so it matches what the admin sees. */
  filteredQuery(query: Pick<AdminParksListQuery, 'q' | 'status'>) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const baseQb = this.parks
      .createQueryBuilder('p')
      .setParameter('thirtyDaysAgo', thirtyDaysAgo.toISOString());

    // Same rules as the public search: "Yellowstone, WY" / "Yellowstone, Wyoming"
    // narrows by state, a bare state ("WY", "Wyoming") matches that state.
    const { place: text, stateCodes } = parsePlaceQuery(query.q?.trim() ?? '');
    if (stateCodes) baseQb.andWhere('p.states && :qStates', { qStates: stateCodes });
    if (text) {
      const textClause =
        'LOWER(p.full_name) LIKE :term OR LOWER(p.park_code) LIKE :term OR LOWER(p.city) LIKE :term';
      const term = `%${text.toLowerCase()}%`;
      const qState = findStateCode(text);
      if (qState && isStateCodeInput(text)) {
        baseQb.andWhere(':qState = ANY(p.states)', { qState });
      } else if (qState) {
        baseQb.andWhere(`(${textClause} OR :qState = ANY(p.states))`, { term, qState });
      } else {
        baseQb.andWhere(`(${textClause})`, { term });
      }
    }

    // Archived parks are out of the way unless asked for by name.
    if (query.status === 'archived') {
      baseQb.andWhere('p.archived_at IS NOT NULL');
    } else {
      baseQb.andWhere('p.archived_at IS NULL');
    }
    if (query.status === 'synced') {
      baseQb.andWhere(SYNCED_EXPR);
    } else if (query.status === 'issue') {
      baseQb.andWhere(`NOT ${SYNCED_EXPR}`);
    } else if (query.status === 'locked') {
      baseQb.andWhere('p.manually_managed = true AND p.nps_id IS NOT NULL');
    } else if (query.status === 'manual') {
      baseQb.andWhere('p.nps_id IS NULL');
    }
    return baseQb;
  }

  async list(query: AdminParksListQuery): Promise<{
    data: ParksListRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const limit = query.limit ?? 24;
    const baseQb = this.filteredQuery(query);

    // Total (matches filter, no pagination)
    const total = await baseQb.clone().getCount();

    // Paginated data query with joined counts + hero photo (correlated subquery)
    const dataQb = baseQb
      .clone()
      .select([
        'p.park_code AS "parkCode"',
        'p.full_name AS "fullName"',
        'p.designation AS designation',
        'p.states AS states',
        'p.updated_at AS "updatedAt"',
        'p.id AS id',
        'p.nps_id AS "npsId"',
        'p.manually_managed AS "manuallyManaged"',
        'p.archived_at AS "archivedAt"',
        `(p.is_active AND p.xl_approved AND p.xl_editorial IS NOT NULL) AS published`,
      ])
      .addSelect(
        `(SELECT COUNT(*) FROM park_trails t WHERE t.park_id = p.id)::int`,
        'trailsCount',
      )
      .addSelect(
        `(SELECT COUNT(*) FROM park_campgrounds c WHERE c.park_id = p.id)::int`,
        'campgroundsCount',
      )
      .addSelect(
        `(SELECT COUNT(*) FROM park_photos ph WHERE ph.park_id = p.id)::int`,
        'photosCount',
      )
      .addSelect(
        `(
          SELECT COALESCE(ph.r2_path, ph.nps_source_url)
          FROM park_photos ph
          WHERE ph.park_id = p.id
          ORDER BY ph.sort_order ASC, ph.created_at ASC
          LIMIT 1
        )`,
        'heroPhotoUrl',
      )
      .addSelect(`${SYNCED_EXPR}`, 'isSynced')
      // Newest first, so a park an admin just created is at the top.
      .orderBy('p.created_at', 'DESC')
      .addOrderBy('p.id', 'DESC')
      .limit(limit + 1);

    if (query.cursor) {
      const decoded = Buffer.from(query.cursor, 'base64').toString('utf8');
      const cursorId = decoded.split('|').pop();
      // Keyed off the row itself: a JS Date would drop created_at's microseconds.
      dataQb.andWhere(
        '(p.created_at, p.id) < (SELECT c.created_at, c.id FROM parks c WHERE c.id = CAST(:cursorId AS uuid))',
        { cursorId },
      );
    }

    const raw = await dataQb.getRawMany<{
      parkCode: string;
      fullName: string;
      designation: string | null;
      states: string[];
      updatedAt: Date | string;
      id: string;
      trailsCount: number | string;
      campgroundsCount: number | string;
      photosCount: number | string;
      heroPhotoUrl: string | null;
      isSynced: boolean;
      npsId: string | null;
      manuallyManaged: boolean;
      archivedAt: Date | string | null;
      published: boolean;
    }>();

    const hasMore = raw.length > limit;
    const sliced = hasMore ? raw.slice(0, limit) : raw;

    const data: ParksListRow[] = sliced.map((r) => ({
      parkCode: r.parkCode,
      fullName: r.fullName,
      designation: r.designation,
      states: r.states ?? [],
      heroPhotoUrl: r.heroPhotoUrl,
      trailsCount: Number(r.trailsCount) || 0,
      campgroundsCount: Number(r.campgroundsCount) || 0,
      photosCount: Number(r.photosCount) || 0,
      syncStatus: r.isSynced ? 'synced' : 'issue',
      lastSyncedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
      source: r.npsId ? 'nps' : 'manual',
      manuallyManaged: Boolean(r.manuallyManaged),
      archivedAt: r.archivedAt ? new Date(r.archivedAt).toISOString() : null,
      published: Boolean(r.published),
    }));

    let next_cursor: string | null = null;
    if (hasMore && sliced.length > 0) {
      const last = sliced[sliced.length - 1];
      next_cursor = Buffer.from(`${last.parkCode}|${last.id}`).toString(
        'base64',
      );
    }

    return { data, next_cursor, total };
  }

  async triggerSync(
    jobName: string,
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const q = this.queues.get(jobName);
    if (!q) {
      throw new BadRequestException(
        `Unknown job: ${jobName}. Valid: ${ALL_QUEUES.join(', ')}`,
      );
    }
    const job = await q.add(
      'admin-triggered',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.parks.sync_trigger',
      targetType: 'sync_job',
      targetId: jobName,
      ipAddress: ipAddress ?? undefined,
    });
    return { ok: true, jobId: job.id };
  }

  async photosAudit(query: AdminPhotosAuditQuery) {
    const limit = query.limit ?? 50;

    // Category counts (independent of pagination, scoped by parkCode if provided)
    const countBase = this.photos
      .createQueryBuilder('ph')
      .leftJoin(Park, 'p', 'p.id = ph.park_id');
    if (query.parkCode) {
      countBase.andWhere('p.park_code = :parkCode', {
        parkCode: query.parkCode,
      });
    }

    const [missingCredit, approved] = await Promise.all([
      countBase.clone().andWhere('ph.credit IS NULL').getCount(),
      countBase.clone().andWhere('ph.credit IS NOT NULL').getCount(),
    ]);

    // broken_url: detecting broken URLs requires a scheduled HEAD-check job (out of scope)
    const brokenUrl = 0;

    const category_counts = {
      missing_credit: missingCredit,
      broken_url: brokenUrl,
      approved,
    };

    // Main query with category filter + cursor pagination
    const qb = this.photos
      .createQueryBuilder('ph')
      .leftJoin(Park, 'p', 'p.id = ph.park_id')
      .select([
        'ph.id AS id',
        'p.park_code AS "parkCode"',
        'p.full_name AS "parkName"',
        'ph.nps_source_url AS "npsSourceUrl"',
        'ph.credit AS credit',
        'ph.r2_path AS "r2Path"',
        'ph.created_at AS "createdAt"',
      ])
      .orderBy('ph.created_at', 'DESC')
      .addOrderBy('ph.id', 'ASC')
      .limit(limit + 1);

    if (query.parkCode) {
      qb.andWhere('p.park_code = :parkCode', { parkCode: query.parkCode });
    }

    if (query.category === 'missing_credit') {
      qb.andWhere('ph.credit IS NULL');
    } else if (query.category === 'approved') {
      qb.andWhere('ph.credit IS NOT NULL');
    } else if (query.category === 'broken_url') {
      // Not detectable without HEAD-check job; return nothing for this category
      qb.andWhere('1 = 0');
    }

    if (query.cursor) {
      const decoded = Buffer.from(query.cursor, 'base64').toString('utf8');
      const [createdAt, id] = decoded.split('|');
      qb.andWhere(
        '(ph.created_at, ph.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts: createdAt, id },
      );
    }

    const rows = await qb.getRawMany<{
      id: string;
      parkCode: string;
      parkName: string;
      npsSourceUrl: string;
      credit: string | null;
      r2Path: string | null;
      createdAt: Date | string;
    }>();

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;

    const photos = sliced.map((r) => ({
      id: r.id,
      parkCode: r.parkCode,
      parkName: r.parkName,
      npsSourceUrl: r.npsSourceUrl,
      credit: r.credit,
      r2Path: r.r2Path,
      status: r.credit === null ? 'missing_credit' : 'approved',
    }));

    let total: number;
    if (query.category === 'missing_credit') total = missingCredit;
    else if (query.category === 'approved') total = approved;
    else if (query.category === 'broken_url') total = brokenUrl;
    else total = missingCredit + approved;

    let next_cursor: string | null = null;
    if (hasMore && sliced.length > 0) {
      const last = sliced[sliced.length - 1];
      const ts =
        last.createdAt instanceof Date
          ? last.createdAt.toISOString()
          : String(last.createdAt);
      next_cursor = Buffer.from(`${ts}|${last.id}`).toString('base64');
    }

    return { category_counts, total, photos, next_cursor };
  }

  async irmaUpload(
    parkCode: string,
    boundary: { type: 'MultiPolygon'; coordinates: number[][][][] },
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const park = await this.parks.findOne({ where: { parkCode } });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    await this.parks.update({ id: park.id }, { boundary } as Parameters<
      typeof this.parks.update
    >[1]);
    await this.audit.write({
      adminUserId,
      action: 'admin.parks.irma_upload',
      targetType: 'park',
      targetId: parkCode,
      ipAddress: ipAddress ?? undefined,
    });
    return { ok: true };
  }

  async uploadPhoto(
    parkCode: string,
    file: Express.Multer.File,
    opts: {
      credit?: string;
      altText?: string;
      caption?: string;
      sortOrder?: number;
      adminUserId: string;
      ipAddress: string | null;
    },
  ) {
    const park = await this.parks.findOne({ where: { parkCode } });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);

    const uploaded = await this.cloudinary.uploadImage(
      file.buffer,
      'ridejoy/parks',
      {
        resourceType: 'auto',
      },
    );

    const maxOrder = await this.photos
      .createQueryBuilder('ph')
      .select('COALESCE(MAX(ph.sort_order), -1)', 'max')
      .where('ph.park_id = :parkId', { parkId: park.id })
      .getRawOne<{ max: number }>();

    const sortOrder = opts.sortOrder ?? Number(maxOrder?.max ?? -1) + 1;

    const photo = this.photos.create({
      parkId: park.id,
      r2Path: uploaded.secureUrl,
      npsSourceUrl: null,
      credit: opts.credit ?? null,
      altText: opts.altText ?? null,
      caption: opts.caption ?? null,
      sortOrder,
    });
    await this.photos.save(photo);

    await this.audit.write({
      adminUserId: opts.adminUserId,
      action: 'admin.parks.photo_upload',
      targetType: 'park',
      targetId: parkCode,
      ipAddress: opts.ipAddress ?? undefined,
    });

    return {
      ok: true,
      photo: { id: photo.id, url: uploaded.secureUrl, sortOrder },
    };
  }

  async deletePhoto(
    parkCode: string,
    photoId: string,
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const park = await this.parks.findOne({ where: { parkCode } });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);

    const photo = await this.photos.findOne({
      where: { id: photoId, parkId: park.id },
    });
    if (!photo) throw new NotFoundException(`Photo ${photoId} not found`);

    if (photo.r2Path && photo.npsSourceUrl === null) {
      const publicId = photo.r2Path
        .split('/')
        .slice(-2)
        .join('/')
        .replace(/\.[^.]+$/, '');
      await this.cloudinary.deleteImage(publicId).catch(() => null);
    }

    await this.photos.delete({ id: photoId });
    // The sync would put an NPS photo straight back, so removing one is an
    // edit the park has to be locked to keep.
    const autoLocked = photo.r2Path === null ? await this.lockIfNps(park, adminUserId) : false;

    await this.audit.write({
      adminUserId,
      action: 'admin.parks.photo_delete',
      targetType: 'park',
      targetId: parkCode,
      payload: { photoId, autoLocked },
      ipAddress: ipAddress ?? undefined,
    });

    return { ok: true, autoLocked };
  }

  // ---------------------------------------------------------------------------
  // Manual park management
  // ---------------------------------------------------------------------------

  async findParkOr404(parkCode: string): Promise<Park> {
    const park = await this.parks.findOne({ where: { parkCode } });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    return park;
  }

  /**
   * Locks an NPS park against the nightly sync, so the edit being made now
   * survives 02:00 UTC. A hand-made park is already the admin's. Returns
   * whether this call is what locked it.
   */
  async lockIfNps(park: Park, adminUserId: string): Promise<boolean> {
    if (park.npsId === null || park.manuallyManaged) return false;
    await this.parks.update(
      { id: park.id },
      { manuallyManaged: true, managedAt: new Date(), managedBy: adminUserId },
    );
    park.manuallyManaged = true;
    return true;
  }

  async getDetail(parkCode: string) {
    const park = await this.findParkOr404(parkCode);
    const [photos, campgrounds, trails, alerts] = await Promise.all([
      this.photos.find({
        where: { parkId: park.id },
        order: { sortOrder: 'ASC', createdAt: 'ASC' },
      }),
      this.countWhere('park_campgrounds', park.id),
      this.countWhere('park_trails', park.id),
      this.countWhere('park_alerts', park.id),
    ]);
    return {
      id: park.id,
      parkCode: park.parkCode,
      npsId: park.npsId,
      source: park.npsId ? ('nps' as const) : ('manual' as const),
      fullName: park.fullName,
      name: park.name,
      designation: park.designation,
      description: park.description,
      states: park.states ?? [],
      location: park.location,
      streetAddress: park.streetAddress,
      city: park.city,
      directionsInfo: park.directionsInfo,
      directionsUrl: park.directionsUrl,
      weatherInfo: park.weatherInfo,
      npsUrl: park.npsUrl,
      xlPrimaryUrl: park.xlPrimaryUrl,
      xlSecondaryUrl: park.xlSecondaryUrl,
      hasHorseActivity: park.hasHorseActivity,
      hasHorseCamping: park.hasHorseCamping,
      isActive: park.isActive,
      xlApproved: park.xlApproved,
      xlEditorial: park.xlEditorial,
      operatingHours: park.operatingHours,
      contacts: park.contacts,
      entranceFees: park.entranceFees,
      entrancePasses: park.entrancePasses,
      hasBoundary: park.boundary !== null,
      manuallyManaged: park.manuallyManaged,
      managedAt: park.managedAt?.toISOString() ?? null,
      archivedAt: park.archivedAt?.toISOString() ?? null,
      published:
        park.isActive && park.xlApproved && park.xlEditorial !== null && park.archivedAt === null,
      createdAt: park.createdAt.toISOString(),
      updatedAt: park.updatedAt.toISOString(),
      photos: photos.map((ph) => ({
        id: ph.id,
        url: ph.r2Path ?? ph.npsSourceUrl,
        source: ph.r2Path ? ('upload' as const) : ('nps' as const),
        credit: ph.credit,
        caption: ph.caption,
        altText: ph.altText,
        sortOrder: ph.sortOrder,
      })),
      counts: { campgrounds, trails, alerts },
    };
  }

  private async countWhere(table: string, parkId: string): Promise<number> {
    const row = await this.parks.manager
      .createQueryBuilder()
      .select('COUNT(*)::int', 'n')
      .from(table, 't')
      .where('t.park_id = :parkId', { parkId })
      .getRawOne<{ n: number }>();
    return Number(row?.n ?? 0);
  }

  async create(dto: CreateParkDto, adminUserId: string, ipAddress: string | null) {
    const parkCode = dto.parkCode.trim().toLowerCase();
    if (NPS_CODE_PATTERN.test(parkCode)) {
      throw new BadRequestException(
        'Four-letter codes are reserved for NPS parks. Add a state or a word, e.g. "big-woods-sf".',
      );
    }
    if (RESERVED_PARK_CODES.has(parkCode)) {
      throw new BadRequestException(`"${parkCode}" is a reserved word and cannot be a park code`);
    }
    const existing = await this.parks.findOne({ where: { parkCode } });
    if (existing) {
      throw new ConflictException(
        existing.archivedAt
          ? `Park code "${parkCode}" belongs to an archived park. Restore it instead.`
          : `Park code "${parkCode}" is already in use`,
      );
    }

    const park = this.parks.create({
      ...this.pickParkFields(dto),
      parkCode,
      npsId: null,
      isActive: true,
      xlApproved: dto.xlApproved ?? false,
      // A hand-made park is the admin's from the start, should NPS ever ship
      // the same code.
      manuallyManaged: true,
      managedAt: new Date(),
      managedBy: adminUserId,
    });
    await this.parks.save(park);

    await this.audit.write({
      adminUserId,
      action: 'admin.parks.create',
      targetType: 'park',
      targetId: parkCode,
      payload: { fullName: park.fullName },
      ipAddress: ipAddress ?? undefined,
    });
    return this.getDetail(parkCode);
  }

  /**
   * The fields an edit may write, picked one by one. The global
   * ValidationPipe does not strip unknown keys, so spreading the body would
   * let a caller set `npsId`, `isActive` or `archivedAt`.
   */
  private pickParkFields(dto: Partial<ParkFieldsDto>): Partial<Park> {
    const out: Partial<Park> = {};
    for (const key of [...NPS_OWNED_FIELDS, ...ADMIN_OWNED_FIELDS]) {
      const value = dto[key];
      if (value === undefined) continue;
      // A cleared text box arrives as "", which the public page would render
      // as an empty section; store it as absent.
      (out as Record<string, unknown>)[key] =
        typeof value === 'string' ? value.trim() || null : value;
    }
    return out;
  }

  async update(
    parkCode: string,
    dto: UpdateParkDto,
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const park = await this.findParkOr404(parkCode);
    if (park.archivedAt) {
      throw new ConflictException('This park is archived. Restore it before editing.');
    }
    const changes = this.pickParkFields(dto);
    const fields = Object.keys(changes);
    if (fields.length === 0) return { park: await this.getDetail(parkCode), autoLocked: false };

    const touchesNps = fields.some((f) => (NPS_OWNED_FIELDS as readonly string[]).includes(f));
    const autoLocked = touchesNps ? await this.lockIfNps(park, adminUserId) : false;

    await this.parks.update({ id: park.id }, changes as Parameters<typeof this.parks.update>[1]);

    await this.audit.write({
      adminUserId,
      action: 'admin.parks.update',
      targetType: 'park',
      targetId: parkCode,
      payload: { fields, autoLocked },
      ipAddress: ipAddress ?? undefined,
    });
    return { park: await this.getDetail(parkCode), autoLocked };
  }

  async archive(parkCode: string, adminUserId: string, ipAddress: string | null) {
    const park = await this.findParkOr404(parkCode);
    if (park.archivedAt) return this.getDetail(parkCode);
    await this.parks.update(
      { id: park.id },
      { archivedAt: new Date(), archivedBy: adminUserId, isActive: false },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.parks.archive',
      targetType: 'park',
      targetId: parkCode,
      ipAddress: ipAddress ?? undefined,
    });
    return this.getDetail(parkCode);
  }

  async restore(parkCode: string, adminUserId: string, ipAddress: string | null) {
    const park = await this.findParkOr404(parkCode);
    if (!park.archivedAt) return this.getDetail(parkCode);
    // An NPS park that left the feed while archived would be switched off
    // again by the next sync, so a restored NPS park comes back locked.
    const lock = park.npsId !== null && !park.manuallyManaged;
    await this.parks.update(
      { id: park.id },
      {
        archivedAt: null,
        archivedBy: null,
        isActive: true,
        ...(lock ? { manuallyManaged: true, managedAt: new Date(), managedBy: adminUserId } : {}),
      },
    );
    await this.audit.write({
      adminUserId,
      action: 'admin.parks.restore',
      targetType: 'park',
      targetId: parkCode,
      payload: { autoLocked: lock },
      ipAddress: ipAddress ?? undefined,
    });
    return this.getDetail(parkCode);
  }

  async setLock(
    parkCode: string,
    locked: boolean,
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const park = await this.findParkOr404(parkCode);
    if (!locked && park.npsId === null) {
      throw new BadRequestException(
        'This park was made by hand and has no NPS data to sync from, so it stays managed here.',
      );
    }
    await this.parks.update(
      { id: park.id },
      locked
        ? { manuallyManaged: true, managedAt: new Date(), managedBy: adminUserId }
        : { manuallyManaged: false, managedAt: null, managedBy: null },
    );
    await this.audit.write({
      adminUserId,
      action: locked ? 'admin.parks.lock' : 'admin.parks.unlock',
      targetType: 'park',
      targetId: parkCode,
      ipAddress: ipAddress ?? undefined,
    });
    return this.getDetail(parkCode);
  }

  async updatePhoto(
    parkCode: string,
    photoId: string,
    dto: UpdateParkPhotoDto,
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const park = await this.findParkOr404(parkCode);
    const photo = await this.photos.findOne({ where: { id: photoId, parkId: park.id } });
    if (!photo) throw new NotFoundException(`Photo ${photoId} not found`);

    const changes: Partial<Pick<ParkPhoto, 'credit' | 'caption' | 'altText' | 'sortOrder'>> = {};
    if (dto.credit !== undefined) changes.credit = dto.credit?.trim() || null;
    if (dto.caption !== undefined) changes.caption = dto.caption?.trim() || null;
    if (dto.altText !== undefined) changes.altText = dto.altText?.trim() || null;
    if (dto.sortOrder !== undefined) changes.sortOrder = dto.sortOrder;
    const fields = Object.keys(changes);
    if (fields.length === 0) return { ok: true, autoLocked: false };

    await this.photos.update({ id: photo.id }, changes);
    const autoLocked = photo.r2Path === null ? await this.lockIfNps(park, adminUserId) : false;

    await this.audit.write({
      adminUserId,
      action: 'admin.parks.photo_update',
      targetType: 'park',
      targetId: parkCode,
      payload: { photoId, fields, autoLocked },
      ipAddress: ipAddress ?? undefined,
    });
    return { ok: true, autoLocked };
  }

  async reorderPhotos(
    parkCode: string,
    photoIds: string[],
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const park = await this.findParkOr404(parkCode);
    const owned = await this.photos.find({ where: { parkId: park.id } });
    const ownedIds = new Set(owned.map((p) => p.id));
    if (photoIds.length !== owned.length || photoIds.some((id) => !ownedIds.has(id))) {
      throw new BadRequestException('photoIds must list every photo of this park exactly once');
    }
    await this.photos.manager.transaction(async (tx) => {
      for (const [index, id] of photoIds.entries()) {
        await tx.update(ParkPhoto, { id }, { sortOrder: index });
      }
    });
    const hasNpsPhotos = owned.some((p) => p.r2Path === null);
    const autoLocked = hasNpsPhotos ? await this.lockIfNps(park, adminUserId) : false;

    await this.audit.write({
      adminUserId,
      action: 'admin.parks.photo_reorder',
      targetType: 'park',
      targetId: parkCode,
      payload: { autoLocked },
      ipAddress: ipAddress ?? undefined,
    });
    return { ok: true, autoLocked };
  }

  async search(q: string) {
    if (!q || q.trim().length === 0) return { results: [] };
    const trimmed = q.trim().toLowerCase();
    const results = await this.parks
      .createQueryBuilder('p')
      .select([
        'p.park_code AS "parkCode"',
        'p.full_name AS "fullName"',
        'p.designation AS designation',
        'p.states AS states',
      ])
      .where('p.is_active = true AND p.archived_at IS NULL')
      .andWhere('(LOWER(p.full_name) LIKE :q OR p.park_code = :exact)', {
        q: `%${trimmed}%`,
        exact: trimmed,
      })
      .orderBy('p.full_name', 'ASC')
      .limit(10)
      .getRawMany();
    return { results };
  }
}
