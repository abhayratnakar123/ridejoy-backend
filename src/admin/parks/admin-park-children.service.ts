import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkAlert } from '../../parks/entities/park-alert.entity';
import { ParkCampground } from '../../parks/entities/park-campground.entity';
import { ParkTrail } from '../../parks/entities/park-trail.entity';
import { recomputeHasHorseCamping } from '../../sync/jobs/sync-nps-campgrounds.processor';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminParksService } from './admin-parks.service';
import {
  AlertDto,
  CampgroundDto,
  TrailDto,
  TrailListQueryDto,
  UpdateAlertDto,
  UpdateCampgroundDto,
  UpdateTrailDto,
} from './dto/park-children.dto';

interface Actor {
  adminUserId: string;
  ipAddress: string | null;
}

/** Drop undefined keys and turn cleared text boxes into NULL. */
function clean<T extends object>(dto: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(dto)) {
    if (value === undefined) continue;
    out[key] = typeof value === 'string' ? value.trim() || null : value;
  }
  return out as Partial<T>;
}

/**
 * Campgrounds, trails and alerts of one park, as admins edit them.
 *
 * Rows an admin adds carry no NPS / OSM id, which is what keeps the nightly
 * syncs from retiring them. Rows the feeds own can be adjusted, which locks
 * the park so the edit survives the next sync.
 */
@Injectable()
export class AdminParkChildrenService {
  constructor(
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    @InjectRepository(ParkCampground) private readonly campgrounds: Repository<ParkCampground>,
    @InjectRepository(ParkTrail) private readonly trails: Repository<ParkTrail>,
    @InjectRepository(ParkAlert) private readonly alerts: Repository<ParkAlert>,
    private readonly parksAdmin: AdminParksService,
    private readonly audit: AuditLogService,
  ) {}

  private log(action: string, parkCode: string, payload: unknown, actor: Actor) {
    return this.audit.write({
      adminUserId: actor.adminUserId,
      action,
      targetType: 'park',
      targetId: parkCode,
      payload,
      ipAddress: actor.ipAddress ?? undefined,
    });
  }

  // --------------------------------------------------------------------------
  // Campgrounds
  // --------------------------------------------------------------------------

  async listCampgrounds(parkCode: string) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const rows = await this.campgrounds.find({
      where: { parkId: park.id },
      order: { isActive: 'DESC', name: 'ASC' },
    });
    return { data: rows.map(toCampground) };
  }

  private async campgroundOr404(park: Park, id: string) {
    const row = await this.campgrounds.findOne({ where: { id, parkId: park.id } });
    if (!row) throw new NotFoundException(`Campground ${id} not found`);
    return row;
  }

  async createCampground(parkCode: string, dto: CampgroundDto, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.campgrounds.save(
      this.campgrounds.create({ ...clean(dto), parkId: park.id, npsId: null } as Partial<ParkCampground>),
    );
    await recomputeHasHorseCamping(this.campgrounds, this.parks, park.id);
    await this.log('admin.parks.campgrounds.create', parkCode, { campgroundId: row.id }, actor);
    return toCampground(row);
  }

  async updateCampground(parkCode: string, id: string, dto: UpdateCampgroundDto, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.campgroundOr404(park, id);
    const changes = clean(dto);
    await this.campgrounds.update({ id: row.id }, changes as Parameters<typeof this.campgrounds.update>[1]);
    const autoLocked = row.npsId !== null ? await this.parksAdmin.lockIfNps(park, actor.adminUserId) : false;
    await recomputeHasHorseCamping(this.campgrounds, this.parks, park.id);
    await this.log(
      'admin.parks.campgrounds.update',
      parkCode,
      { campgroundId: row.id, fields: Object.keys(changes), autoLocked },
      actor,
    );
    return { campground: toCampground(await this.campgrounds.findOneByOrFail({ id: row.id })), autoLocked };
  }

  /** Hand-made rows are deleted; NPS rows are switched off (the feed owns them). */
  async removeCampground(parkCode: string, id: string, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.campgroundOr404(park, id);
    let autoLocked = false;
    if (row.npsId === null) {
      await this.campgrounds.delete({ id: row.id });
    } else {
      await this.campgrounds.update({ id: row.id }, { isActive: false });
      autoLocked = await this.parksAdmin.lockIfNps(park, actor.adminUserId);
    }
    await recomputeHasHorseCamping(this.campgrounds, this.parks, park.id);
    await this.log('admin.parks.campgrounds.delete', parkCode, { campgroundId: row.id, autoLocked }, actor);
    return { ok: true, autoLocked };
  }

  // --------------------------------------------------------------------------
  // Trails
  // --------------------------------------------------------------------------

  async listTrails(parkCode: string, query: TrailListQueryDto) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const qb = this.trails
      .createQueryBuilder('t')
      .select([
        't.id AS id',
        't.name AS name',
        't.surface AS surface',
        't.difficulty AS difficulty',
        't.length_meters AS "lengthMeters"',
        't.horse_friendly AS "horseFriendly"',
        't.bicycle_allowed AS "bicycleAllowed"',
        't.foot_allowed AS "footAllowed"',
        't.is_active AS "isActive"',
        't.osm_id AS "osmId"',
        't.irma_source AS "irmaSource"',
        '(t.geometry IS NOT NULL) AS "hasGeometry"',
      ])
      .where('t.park_id = :parkId', { parkId: park.id });

    if (query.source === 'manual') qb.andWhere('t.osm_id IS NULL AND t.irma_source IS NULL');
    else if (query.source === 'osm') qb.andWhere('t.osm_id IS NOT NULL');
    else if (query.source === 'irma') qb.andWhere('t.irma_source IS NOT NULL');
    if (query.q?.trim()) qb.andWhere('LOWER(t.name) LIKE :q', { q: `%${query.q.trim().toLowerCase()}%` });

    const total = await qb.clone().getCount();
    const rows = await qb
      .orderBy('t.is_active', 'DESC')
      .addOrderBy('t.length_meters', 'DESC')
      .addOrderBy('t.id', 'ASC')
      .offset(query.offset ?? 0)
      .limit(query.limit ?? 50)
      .getRawMany<RawTrail>();
    return { data: rows.map(toTrail), total };
  }

  private async trailOr404(park: Park, id: string) {
    const row = await this.trails.findOne({ where: { id, parkId: park.id } });
    if (!row) throw new NotFoundException(`Trail ${id} not found`);
    return row;
  }

  /** When a line is drawn but no length typed, measure the line. */
  private async measureIfNeeded(id: string, dto: Partial<TrailDto>) {
    if (dto.geometry && dto.lengthMeters === undefined) {
      await this.trails.query(
        `UPDATE park_trails SET length_meters = ST_Length(geometry)::int WHERE id = $1 AND geometry IS NOT NULL`,
        [id],
      );
    }
  }

  async createTrail(parkCode: string, dto: TrailDto, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.trails.save(
      this.trails.create({
        ...clean(dto),
        parkId: park.id,
        osmId: null,
        irmaSource: null,
      } as Partial<ParkTrail>),
    );
    await this.measureIfNeeded(row.id, dto);
    await this.log('admin.parks.trails.create', parkCode, { trailId: row.id }, actor);
    return this.trailById(row.id);
  }

  async updateTrail(parkCode: string, id: string, dto: UpdateTrailDto, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.trailOr404(park, id);
    const fromFeed = row.osmId !== null || row.irmaSource !== null;
    // The OSM sync rewrites a fed trail's shape and tags, so the only edits
    // that mean anything there are switching it off and the horse flag.
    const allowed: Partial<UpdateTrailDto> = fromFeed
      ? { isActive: dto.isActive, horseFriendly: dto.horseFriendly }
      : dto;
    const changes = clean(allowed);
    if (Object.keys(changes).length > 0) {
      await this.trails.save({ id: row.id, ...changes } as Partial<ParkTrail>);
      await this.measureIfNeeded(row.id, changes);
    }
    const autoLocked = fromFeed ? await this.parksAdmin.lockIfNps(park, actor.adminUserId) : false;
    await this.log(
      'admin.parks.trails.update',
      parkCode,
      { trailId: row.id, fields: Object.keys(changes), autoLocked },
      actor,
    );
    return { trail: await this.trailById(row.id), autoLocked };
  }

  async removeTrail(parkCode: string, id: string, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.trailOr404(park, id);
    const fromFeed = row.osmId !== null || row.irmaSource !== null;
    let autoLocked = false;
    if (fromFeed) {
      await this.trails.update({ id: row.id }, { isActive: false });
      autoLocked = await this.parksAdmin.lockIfNps(park, actor.adminUserId);
    } else {
      await this.trails.delete({ id: row.id });
    }
    await this.log('admin.parks.trails.delete', parkCode, { trailId: row.id, autoLocked }, actor);
    return { ok: true, autoLocked };
  }

  private async trailById(id: string) {
    const raw = await this.trails
      .createQueryBuilder('t')
      .select([
        't.id AS id',
        't.name AS name',
        't.surface AS surface',
        't.difficulty AS difficulty',
        't.length_meters AS "lengthMeters"',
        't.horse_friendly AS "horseFriendly"',
        't.bicycle_allowed AS "bicycleAllowed"',
        't.foot_allowed AS "footAllowed"',
        't.is_active AS "isActive"',
        't.osm_id AS "osmId"',
        't.irma_source AS "irmaSource"',
        '(t.geometry IS NOT NULL) AS "hasGeometry"',
      ])
      .where('t.id = :id', { id })
      .getRawOne<RawTrail>();
    if (!raw) throw new NotFoundException(`Trail ${id} not found`);
    return toTrail(raw);
  }

  // --------------------------------------------------------------------------
  // Alerts
  // --------------------------------------------------------------------------

  async listAlerts(parkCode: string) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const rows = await this.alerts.find({
      where: { parkId: park.id },
      order: { isActive: 'DESC', createdAt: 'DESC' },
    });
    return { data: rows.map(toAlert) };
  }

  /** NPS alerts are the park service's notices: shown, never rewritten here. */
  private async manualAlertOr404(park: Park, id: string) {
    const row = await this.alerts.findOne({ where: { id, parkId: park.id } });
    if (!row) throw new NotFoundException(`Alert ${id} not found`);
    if (row.npsId !== null) {
      throw new ForbiddenException('NPS alerts come from the park service and cannot be edited here');
    }
    return row;
  }

  async createAlert(parkCode: string, dto: AlertDto, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.alerts.save(
      this.alerts.create({ ...clean(dto), parkId: park.id, npsId: null } as Partial<ParkAlert>),
    );
    await this.log('admin.parks.alerts.create', parkCode, { alertId: row.id }, actor);
    return toAlert(row);
  }

  async updateAlert(parkCode: string, id: string, dto: UpdateAlertDto, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.manualAlertOr404(park, id);
    const changes = clean(dto);
    await this.alerts.update({ id: row.id }, changes as Parameters<typeof this.alerts.update>[1]);
    await this.log('admin.parks.alerts.update', parkCode, { alertId: row.id, fields: Object.keys(changes) }, actor);
    return toAlert(await this.alerts.findOneByOrFail({ id: row.id }));
  }

  async removeAlert(parkCode: string, id: string, actor: Actor) {
    const park = await this.parksAdmin.findParkOr404(parkCode);
    const row = await this.manualAlertOr404(park, id);
    await this.alerts.delete({ id: row.id });
    await this.log('admin.parks.alerts.delete', parkCode, { alertId: row.id }, actor);
    return { ok: true };
  }
}

// ----------------------------------------------------------------------------
// Response shapes
// ----------------------------------------------------------------------------

function toCampground(c: ParkCampground) {
  return {
    id: c.id,
    source: c.npsId ? ('nps' as const) : ('manual' as const),
    name: c.name,
    description: c.description,
    url: c.url,
    location: c.location,
    totalSites: c.totalSites,
    horseSites: c.horseSites,
    groupSites: c.groupSites,
    tentOnlySites: c.tentOnlySites,
    electricalHookupSites: c.electricalHookupSites,
    rvOnlySites: c.rvOnlySites,
    walkBoatSites: c.walkBoatSites,
    otherSites: c.otherSites,
    reservationInfo: c.reservationInfo,
    reservationUrl: c.reservationUrl,
    fees: Array.isArray(c.fees) ? c.fees : [],
    isActive: c.isActive,
  };
}

interface RawTrail {
  id: string;
  name: string | null;
  surface: string | null;
  difficulty: string | null;
  lengthMeters: number | string;
  horseFriendly: boolean;
  bicycleAllowed: boolean;
  footAllowed: boolean;
  isActive: boolean;
  osmId: string | null;
  irmaSource: string | null;
  hasGeometry: boolean;
}

function toTrail(t: RawTrail) {
  return {
    id: t.id,
    source: t.osmId ? ('osm' as const) : t.irmaSource ? ('irma' as const) : ('manual' as const),
    name: t.name,
    surface: t.surface,
    difficulty: t.difficulty,
    lengthMeters: Number(t.lengthMeters) || 0,
    horseFriendly: t.horseFriendly,
    bicycleAllowed: t.bicycleAllowed,
    footAllowed: t.footAllowed,
    isActive: t.isActive,
    hasGeometry: t.hasGeometry,
  };
}

function toAlert(a: ParkAlert) {
  return {
    id: a.id,
    source: a.npsId ? ('nps' as const) : ('manual' as const),
    title: a.title,
    description: a.description,
    category: a.category,
    url: a.url,
    isActive: a.isActive,
    createdAt: a.createdAt.toISOString(),
  };
}
