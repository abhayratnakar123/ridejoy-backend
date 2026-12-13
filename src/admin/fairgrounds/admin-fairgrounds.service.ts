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
import { SYNC_OSM_FAIRGROUNDS_QUEUE } from '../../sync/jobs/sync-osm-fairgrounds.processor';
import { findStateCode, isStateCodeInput, parsePlaceQuery } from '../../parks/us-states';
import { Fairground } from '../../fairgrounds/entities/fairground.entity';
import { FairgroundArena } from '../../fairgrounds/entities/fairground-arena.entity';
import { FairgroundEvent } from '../../fairgrounds/entities/fairground-event.entity';
import { FairgroundPhoto } from '../../fairgrounds/entities/fairground-photo.entity';
import {
  stateName,
  toArena,
  toEvent,
  toPhoto,
  todayIso,
} from '../../fairgrounds/fairgrounds.mappers';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import { AuditLogService } from '../audit/audit-log.service';
import {
  AdminFairgroundsListQueryDto,
  ArenaDto,
  CreateFairgroundDto,
  EventDto,
  FairgroundFieldsDto,
  RESERVED_FAIRGROUND_SLUGS,
  UpdateArenaDto,
  UpdateEventDto,
  UpdateFairgroundDto,
  UpdateFairgroundPhotoDto,
} from './dto/fairground.dto';

interface Actor {
  adminUserId: string;
  ipAddress: string | null;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Fields an edit may write. The global ValidationPipe keeps unknown keys, so never spread a body. */
const EDITABLE_FIELDS = [
  'name',
  'description',
  'streetAddress',
  'city',
  'county',
  'state',
  'zip',
  'location',
  'websiteUrl',
  'facebookUrl',
  'phone',
  'email',
  'bookingUrl',
  'bookingContact',
  'officeHours',
  'isStateFair',
  'published',
] as const satisfies readonly (keyof FairgroundFieldsDto)[];

/** Drop undefined keys and turn cleared text boxes into NULL. */
function clean<T extends object>(dto: T, keys?: readonly (keyof T)[]): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const key of keys ?? (Object.keys(dto) as (keyof T)[])) {
    const value = dto[key];
    if (value === undefined) continue;
    out[key as string] = typeof value === 'string' ? value.trim() || null : value;
  }
  return out as Partial<T>;
}

export interface AdminFairgroundRow {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  state: string;
  source: Fairground['source'];
  isStateFair: boolean;
  published: boolean;
  archivedAt: string | null;
  heroPhotoUrl: string | null;
  arenaCount: number;
  upcomingEventCount: number;
  hasLocation: boolean;
  updatedAt: string;
}

@Injectable()
export class AdminFairgroundsService {
  constructor(
    @InjectRepository(Fairground) private readonly fairgrounds: Repository<Fairground>,
    @InjectRepository(FairgroundPhoto) private readonly photos: Repository<FairgroundPhoto>,
    @InjectRepository(FairgroundArena) private readonly arenas: Repository<FairgroundArena>,
    @InjectRepository(FairgroundEvent) private readonly events: Repository<FairgroundEvent>,
    private readonly audit: AuditLogService,
    private readonly cloudinary: CloudinaryService,
    @InjectQueue(SYNC_OSM_FAIRGROUNDS_QUEUE) private readonly osmQueue: Queue,
  ) {}

  /** Queues the OpenStreetMap import; it runs in the background, a state at a time. */
  async importFromOsm(states: string[] | undefined, actor: Actor) {
    const job = await this.osmQueue.add(
      'admin-triggered',
      { states: states ?? [] },
      { removeOnComplete: 20, removeOnFail: 50 },
    );
    await this.audit.write({
      adminUserId: actor.adminUserId,
      action: 'admin.fairgrounds.osm_import',
      targetType: 'sync_job',
      targetId: SYNC_OSM_FAIRGROUNDS_QUEUE,
      payload: { states: states ?? 'all' },
      ipAddress: actor.ipAddress ?? undefined,
    });
    return { ok: true, jobId: job.id };
  }

  private log(action: string, f: Pick<Fairground, 'id'>, payload: unknown, actor: Actor) {
    return this.audit.write({
      adminUserId: actor.adminUserId,
      action: `admin.fairgrounds.${action}`,
      targetType: 'fairground',
      targetId: f.id,
      payload,
      ipAddress: actor.ipAddress ?? undefined,
    });
  }

  async findOr404(id: string): Promise<Fairground> {
    const f = await this.fairgrounds.findOne({ where: { id } });
    if (!f) throw new NotFoundException(`Fairground ${id} not found`);
    return f;
  }

  // ---------------------------------------------------------------------------
  // List + stats
  // ---------------------------------------------------------------------------

  /** The list's filters, shared with the bulk-edit export so it matches what the admin sees. */
  filteredQuery(q: Pick<AdminFairgroundsListQueryDto, 'q' | 'state' | 'status'>) {
    const qb = this.fairgrounds.createQueryBuilder('f');
    if (q.status === 'archived') qb.where('f.archived_at IS NOT NULL');
    else qb.where('f.archived_at IS NULL');
    if (q.status === 'published') qb.andWhere('f.published = true');
    else if (q.status === 'hidden') qb.andWhere('f.published = false');
    else if (q.status === 'osm' || q.status === 'state_fair' || q.status === 'manual' || q.status === 'spreadsheet') {
      qb.andWhere('f.source = :source', { source: q.status });
    }
    if (q.state) qb.andWhere('f.state = :state', { state: q.state });
    // Same rules as the public search: "Greenville, OH" / "Greenville, Ohio"
    // narrows by state, a bare state ("OH", "Ohio") matches that state.
    const { place: text, stateCodes } = parsePlaceQuery(q.q?.trim() ?? '');
    if (stateCodes) qb.andWhere('f.state IN (:...qStates)', { qStates: stateCodes });
    if (text) {
      const textClause = 'LOWER(f.name) LIKE :term OR LOWER(f.city) LIKE :term OR f.slug LIKE :term';
      const term = `%${text.toLowerCase()}%`;
      const qState = findStateCode(text);
      if (qState && isStateCodeInput(text)) {
        qb.andWhere('f.state = :qState', { qState });
      } else if (qState) {
        qb.andWhere(`(${textClause} OR f.state = :qState)`, { term, qState });
      } else {
        qb.andWhere(`(${textClause})`, { term });
      }
    }
    return qb;
  }

  async list(q: AdminFairgroundsListQueryDto) {
    const limit = q.limit ?? 24;
    const qb = this.filteredQuery(q);

    const total = await qb.clone().getCount();
    if (q.cursor) {
      const [name, id] = Buffer.from(q.cursor, 'base64').toString('utf8').split('|');
      qb.andWhere('(f.name, f.id) > (CAST(:cName AS varchar), CAST(:cId AS uuid))', { cName: name, cId: id });
    }
    const raw = await qb
      .select([
        'f.id AS id',
        'f.slug AS slug',
        'f.name AS name',
        'f.city AS city',
        'f.state AS state',
        'f.source AS source',
        'f.is_state_fair AS "isStateFair"',
        'f.published AS published',
        'f.archived_at AS "archivedAt"',
        'f.updated_at AS "updatedAt"',
        '(f.location IS NOT NULL) AS "hasLocation"',
      ])
      .addSelect(
        '(SELECT ph.url FROM fairground_photos ph WHERE ph.fairground_id = f.id ORDER BY ph.sort_order, ph.created_at LIMIT 1)',
        'heroPhotoUrl',
      )
      .addSelect('(SELECT COUNT(*) FROM fairground_arenas a WHERE a.fairground_id = f.id)::int', 'arenaCount')
      .addSelect(
        `(SELECT COUNT(*) FROM fairground_events e WHERE e.fairground_id = f.id AND e.is_active AND e.ends_on >= CURRENT_DATE)::int`,
        'upcomingEventCount',
      )
      .orderBy('f.name', 'ASC')
      .addOrderBy('f.id', 'ASC')
      .limit(limit + 1)
      .getRawMany<Omit<AdminFairgroundRow, 'archivedAt' | 'updatedAt'> & { archivedAt: Date | null; updatedAt: Date }>();

    const hasMore = raw.length > limit;
    const page = raw.slice(0, limit);
    const data: AdminFairgroundRow[] = page.map((r) => ({
      ...r,
      arenaCount: Number(r.arenaCount) || 0,
      upcomingEventCount: Number(r.upcomingEventCount) || 0,
      archivedAt: r.archivedAt ? new Date(r.archivedAt).toISOString() : null,
      updatedAt: new Date(r.updatedAt).toISOString(),
    }));
    const last = page[page.length - 1];
    return {
      data,
      total,
      next_cursor: hasMore && last ? Buffer.from(`${last.name}|${last.id}`).toString('base64') : null,
    };
  }

  async stats() {
    const row = await this.fairgrounds
      .createQueryBuilder('f')
      .select('COUNT(*) FILTER (WHERE f.archived_at IS NULL)::int', 'total')
      .addSelect('COUNT(*) FILTER (WHERE f.archived_at IS NULL AND f.published)::int', 'published')
      .addSelect(
        `COUNT(*) FILTER (WHERE f.archived_at IS NULL AND NOT f.published AND f.source <> 'manual')::int`,
        'needsReview',
      )
      .addSelect('COUNT(*) FILTER (WHERE f.archived_at IS NULL AND f.is_state_fair)::int', 'stateFairs')
      .addSelect('COUNT(*) FILTER (WHERE f.archived_at IS NOT NULL)::int', 'archived')
      .getRawOne<{ total: number; published: number; needsReview: number; stateFairs: number; archived: number }>();
    return {
      total: Number(row?.total ?? 0),
      published: Number(row?.published ?? 0),
      needsReview: Number(row?.needsReview ?? 0),
      stateFairs: Number(row?.stateFairs ?? 0),
      archived: Number(row?.archived ?? 0),
    };
  }

  // ---------------------------------------------------------------------------
  // One fairground
  // ---------------------------------------------------------------------------

  async getDetail(id: string) {
    const f = await this.findOr404(id);
    const [photos, arenas, events] = await Promise.all([
      this.photos.find({ where: { fairgroundId: f.id }, order: { sortOrder: 'ASC', createdAt: 'ASC' } }),
      this.arenas.find({ where: { fairgroundId: f.id }, order: { sortOrder: 'ASC', name: 'ASC' } }),
      // Past events too: the admin keeps the calendar tidy.
      this.events.find({ where: { fairgroundId: f.id }, order: { startsOn: 'DESC' } }),
    ]);
    const today = todayIso();
    return {
      id: f.id,
      slug: f.slug,
      name: f.name,
      description: f.description,
      streetAddress: f.streetAddress,
      city: f.city,
      county: f.county,
      state: f.state,
      stateName: stateName(f.state),
      zip: f.zip,
      location: f.location,
      websiteUrl: f.websiteUrl,
      facebookUrl: f.facebookUrl,
      phone: f.phone,
      email: f.email,
      bookingUrl: f.bookingUrl,
      bookingContact: f.bookingContact,
      officeHours: f.officeHours,
      source: f.source,
      isStateFair: f.isStateFair,
      osmId: f.osmId,
      manuallyEdited: f.manuallyEdited,
      published: f.published,
      archivedAt: f.archivedAt?.toISOString() ?? null,
      /** What travelers see right now. */
      visible: f.published && f.archivedAt === null,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
      photos: photos.map(toPhoto),
      arenas: arenas.map(toArena),
      events: events.map((e) => ({ ...toEvent(e), upcoming: e.endsOn >= today })),
    };
  }

  async create(dto: CreateFairgroundDto, actor: Actor) {
    const slug = dto.slug.trim().toLowerCase();
    if (RESERVED_FAIRGROUND_SLUGS.has(slug)) {
      throw new BadRequestException(`"${slug}" is a reserved word and cannot be a fairground address`);
    }
    const taken = await this.fairgrounds.findOne({ where: { slug } });
    if (taken) {
      throw new ConflictException(
        taken.archivedAt
          ? `"${slug}" belongs to an archived fairground. Restore it instead.`
          : `"${slug}" is already used by another fairground`,
      );
    }
    const f = await this.fairgrounds.save(
      this.fairgrounds.create({
        ...clean(dto, EDITABLE_FIELDS),
        slug,
        source: 'manual',
        // Typed in by an admin: an OSM import must never overwrite it.
        manuallyEdited: true,
        published: dto.published ?? false,
      }),
    );
    await this.log('create', f, { slug, name: f.name }, actor);
    return this.getDetail(f.id);
  }

  async update(id: string, dto: UpdateFairgroundDto, actor: Actor) {
    const f = await this.findOr404(id);
    if (f.archivedAt) throw new ConflictException('This fairground is archived. Restore it before editing.');
    const changes = clean(dto, EDITABLE_FIELDS);
    const fields = Object.keys(changes);
    if (fields.length > 0) {
      // Any edit makes the row the admin's; publishing alone doesn't change its data.
      const onlyPublish = fields.length === 1 && fields[0] === 'published';
      await this.fairgrounds.update(
        { id: f.id },
        {
          ...(changes as Parameters<typeof this.fairgrounds.update>[1] & object),
          ...(onlyPublish ? {} : { manuallyEdited: true }),
        },
      );
      await this.log('update', f, { fields }, actor);
    }
    return this.getDetail(f.id);
  }

  async archive(id: string, actor: Actor) {
    const f = await this.findOr404(id);
    if (!f.archivedAt) {
      await this.fairgrounds.update({ id: f.id }, { archivedAt: new Date(), archivedBy: actor.adminUserId });
      await this.log('archive', f, null, actor);
    }
    return this.getDetail(f.id);
  }

  async restore(id: string, actor: Actor) {
    const f = await this.findOr404(id);
    if (f.archivedAt) {
      await this.fairgrounds.update({ id: f.id }, { archivedAt: null, archivedBy: null });
      await this.log('restore', f, null, actor);
    }
    return this.getDetail(f.id);
  }

  // ---------------------------------------------------------------------------
  // Photos
  // ---------------------------------------------------------------------------

  async uploadPhoto(
    id: string,
    file: Express.Multer.File,
    meta: { credit?: string; caption?: string; altText?: string },
    actor: Actor,
  ) {
    const f = await this.findOr404(id);
    if (!file.mimetype?.startsWith('image/')) throw new BadRequestException('Upload an image file');
    if (file.size > MAX_IMAGE_BYTES) throw new BadRequestException('Images must be 10 MB or smaller');
    const uploaded = await this.cloudinary.uploadImage(file.buffer, 'ridejoy/fairgrounds', {
      resourceType: 'image',
    });
    const max = await this.photos
      .createQueryBuilder('ph')
      .select('COALESCE(MAX(ph.sort_order), -1)', 'max')
      .where('ph.fairground_id = :id', { id: f.id })
      .getRawOne<{ max: number }>();
    const photo = await this.photos.save(
      this.photos.create({
        fairgroundId: f.id,
        url: uploaded.secureUrl,
        credit: meta.credit?.trim() || null,
        caption: meta.caption?.trim() || null,
        altText: meta.altText?.trim() || null,
        sortOrder: Number(max?.max ?? -1) + 1,
      }),
    );
    await this.log('photo_upload', f, { photoId: photo.id }, actor);
    return toPhoto(photo);
  }

  private async photoOr404(f: Fairground, photoId: string) {
    const photo = await this.photos.findOne({ where: { id: photoId, fairgroundId: f.id } });
    if (!photo) throw new NotFoundException(`Photo ${photoId} not found`);
    return photo;
  }

  async updatePhoto(id: string, photoId: string, dto: UpdateFairgroundPhotoDto, actor: Actor) {
    const f = await this.findOr404(id);
    const photo = await this.photoOr404(f, photoId);
    const changes = clean(dto, ['credit', 'caption', 'altText']);
    if (Object.keys(changes).length) {
      await this.photos.update({ id: photo.id }, changes);
      await this.log('photo_update', f, { photoId, fields: Object.keys(changes) }, actor);
    }
    return toPhoto(await this.photos.findOneByOrFail({ id: photo.id }));
  }

  async reorderPhotos(id: string, photoIds: string[], actor: Actor) {
    const f = await this.findOr404(id);
    const owned = await this.photos.find({ where: { fairgroundId: f.id } });
    const ownedIds = new Set(owned.map((p) => p.id));
    if (photoIds.length !== owned.length || photoIds.some((pid) => !ownedIds.has(pid))) {
      throw new BadRequestException('photoIds must list every photo of this fairground exactly once');
    }
    await this.photos.manager.transaction(async (tx) => {
      for (const [index, pid] of photoIds.entries()) {
        await tx.update(FairgroundPhoto, { id: pid }, { sortOrder: index });
      }
    });
    await this.log('photo_reorder', f, null, actor);
    return { ok: true };
  }

  async deletePhoto(id: string, photoId: string, actor: Actor) {
    const f = await this.findOr404(id);
    const photo = await this.photoOr404(f, photoId);
    // Cloudinary public id is the last two path segments without the extension.
    const publicId = photo.url.split('/').slice(-2).join('/').replace(/\.[^.]+$/, '');
    await this.cloudinary.deleteImage(publicId).catch(() => null);
    await this.photos.delete({ id: photo.id });
    await this.log('photo_delete', f, { photoId }, actor);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Arenas
  // ---------------------------------------------------------------------------

  private async arenaOr404(f: Fairground, arenaId: string) {
    const arena = await this.arenas.findOne({ where: { id: arenaId, fairgroundId: f.id } });
    if (!arena) throw new NotFoundException(`Arena ${arenaId} not found`);
    return arena;
  }

  async createArena(id: string, dto: ArenaDto, actor: Actor) {
    const f = await this.findOr404(id);
    const arena = await this.arenas.save(
      this.arenas.create({ ...clean(dto), fairgroundId: f.id } as Partial<FairgroundArena>),
    );
    await this.fairgrounds.update({ id: f.id }, { manuallyEdited: true });
    await this.log('arena_create', f, { arenaId: arena.id }, actor);
    return toArena(arena);
  }

  async updateArena(id: string, arenaId: string, dto: UpdateArenaDto, actor: Actor) {
    const f = await this.findOr404(id);
    const arena = await this.arenaOr404(f, arenaId);
    const changes = clean(dto);
    await this.arenas.update({ id: arena.id }, changes as Parameters<typeof this.arenas.update>[1]);
    await this.log('arena_update', f, { arenaId, fields: Object.keys(changes) }, actor);
    return toArena(await this.arenas.findOneByOrFail({ id: arena.id }));
  }

  async deleteArena(id: string, arenaId: string, actor: Actor) {
    const f = await this.findOr404(id);
    const arena = await this.arenaOr404(f, arenaId);
    await this.arenas.delete({ id: arena.id });
    await this.log('arena_delete', f, { arenaId }, actor);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  private async eventOr404(f: Fairground, eventId: string) {
    const ev = await this.events.findOne({ where: { id: eventId, fairgroundId: f.id } });
    if (!ev) throw new NotFoundException(`Event ${eventId} not found`);
    return ev;
  }

  private assertDates(startsOn: string, endsOn: string) {
    if (endsOn < startsOn) throw new BadRequestException('The end date is before the start date');
  }

  async createEvent(id: string, dto: EventDto, actor: Actor) {
    const f = await this.findOr404(id);
    this.assertDates(dto.startsOn, dto.endsOn);
    const ev = await this.events.save(
      this.events.create({ ...clean(dto), fairgroundId: f.id } as Partial<FairgroundEvent>),
    );
    await this.fairgrounds.update({ id: f.id }, { manuallyEdited: true });
    await this.log('event_create', f, { eventId: ev.id }, actor);
    return toEvent(ev);
  }

  async updateEvent(id: string, eventId: string, dto: UpdateEventDto, actor: Actor) {
    const f = await this.findOr404(id);
    const ev = await this.eventOr404(f, eventId);
    this.assertDates(dto.startsOn ?? ev.startsOn, dto.endsOn ?? ev.endsOn);
    const changes = clean(dto);
    await this.events.update({ id: ev.id }, changes as Parameters<typeof this.events.update>[1]);
    await this.log('event_update', f, { eventId, fields: Object.keys(changes) }, actor);
    return toEvent(await this.events.findOneByOrFail({ id: ev.id }));
  }

  async deleteEvent(id: string, eventId: string, actor: Actor) {
    const f = await this.findOr404(id);
    const ev = await this.eventOr404(f, eventId);
    await this.events.delete({ id: ev.id });
    await this.log('event_delete', f, { eventId }, actor);
    return { ok: true };
  }
}
