import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { StayMemory } from '../memories/entities/stay-memory.entity';
import { MemoryLike } from '../memories/entities/memory-like.entity';
import { MemorySave } from '../memories/entities/memory-save.entity';
import { User } from '../users/entities/user.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { AnalyticsService } from '../analytics/analytics.service';
import { UserEventType } from '../analytics/entities/user-event.entity';
import { Report } from '../reports/entities/report.entity';
import { ReportsService } from '../reports/reports.service';
import { resolveDisplayName } from '../utils/display-name.util';
import { ReportReelDto } from './dto/report-reel.dto';
import { ReelDto, ReelFeedResponseDto } from './dto/reel-response.dto';

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 30;

/** Keyset position: the sort columns of the last row on the previous page. */
export interface ReelCursor {
  createdAt: string;
  id: string;
}

/**
 * Cursors are opaque on purpose — base64 of "<iso>|<uuid>". Clients must not
 * construct them; the encoding is free to change.
 */
export function encodeCursor(memory: { createdAt: Date; id: string }): string {
  return Buffer.from(
    `${memory.createdAt.toISOString()}|${memory.id}`,
    'utf8',
  ).toString('base64url');
}

/** Returns null for anything malformed — a bad cursor restarts the feed rather
 *  than 400s, since a stale cursor in a client is not a client error worth
 *  breaking the screen over. */
export function decodeCursor(raw: string | undefined): ReelCursor | null {
  if (!raw) return null;
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const separator = decoded.indexOf('|');
    if (separator < 0) return null;

    const createdAt = decoded.slice(0, separator);
    const id = decoded.slice(separator + 1);
    if (!createdAt || !id) return null;
    if (Number.isNaN(Date.parse(createdAt))) return null;

    return { createdAt, id };
  } catch {
    return null;
  }
}

/**
 * The reels feed: a global, video-first view over published stay memories.
 *
 * One memory is one reel. A stay with three clips plays as three items inside a
 * single reel rather than becoming three feed entries — that keeps likes and
 * moderation at exactly one level, and preserves the one-memory-per-booking
 * rule that makes this content verifiably from real guests.
 *
 * Ordering is strictly reverse-chronological for now. Engagement ranking needs
 * view data that does not exist yet, so any weighting today would be guesswork;
 * `recordView` is what starts collecting the evidence for it.
 */
@Injectable()
export class ReelsService {
  private readonly logger = new Logger(ReelsService.name);

  constructor(
    @InjectRepository(StayMemory)
    private readonly memories: Repository<StayMemory>,
    @InjectRepository(MemoryLike)
    private readonly likes: Repository<MemoryLike>,
    @InjectRepository(MemorySave)
    private readonly saves: Repository<MemorySave>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    private readonly analytics: AnalyticsService,
    private readonly dataSource: DataSource,
    private readonly reports: ReportsService,
  ) {}

  async feed(
    viewerId: string | null,
    rawLimit?: number,
    rawCursor?: string,
  ): Promise<ReelFeedResponseDto> {
    const limit = Math.min(Math.max(rawLimit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const cursor = decodeCursor(rawCursor);

    const qb = this.memories
      .createQueryBuilder('m')
      .where('m.status = :status', { status: 'published' })
      .andWhere('m.hasVideo = true')
      .orderBy('m.createdAt', 'DESC')
      .addOrderBy('m.id', 'DESC')
      // One extra row is the cheapest way to know whether another page exists
      // without a second COUNT over the whole feed.
      .take(limit + 1);

    if (cursor) {
      // Row-value comparison, matching the index's (created_at DESC, id DESC).
      // Comparing the pair — rather than `createdAt < :x OR (= AND id < :y)` —
      // is what makes ties on identical timestamps stable instead of skipping
      // or repeating rows across pages.
      qb.andWhere('(m.createdAt, m.id) < (:cursorCreatedAt, :cursorId)', {
        cursorCreatedAt: cursor.createdAt,
        cursorId: cursor.id,
      });
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      data: await this.hydrate(page, viewerId),
      nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null,
    };
  }

  /**
   * The "Liked" tab: every reel this user has liked, most recently liked first.
   *
   * Ordered by when the like happened, not when the reel was posted — a
   * favourites list is a history of your own taps, so a clip you liked this
   * morning belongs at the top even if it was published last year.
   *
   * Photo-only memories can appear here if the user liked one from the
   * memories feed; likes are stored per memory, and hiding them would make a
   * tap the user made simply vanish.
   */
  likedReels(
    userId: string,
    rawLimit?: number,
    rawCursor?: string,
  ): Promise<ReelFeedResponseDto> {
    return this.collectionFeed(MemoryLike, userId, rawLimit, rawCursor);
  }

  /** The "Saved" tab. Same ordering rule as {@link likedReels}, over the
   *  private bookmark table instead of likes. */
  savedReels(
    userId: string,
    rawLimit?: number,
    rawCursor?: string,
  ): Promise<ReelFeedResponseDto> {
    return this.collectionFeed(MemorySave, userId, rawLimit, rawCursor);
  }

  /**
   * Shared body of the liked and saved tabs: memories joined to a per-user
   * collection table, keyset-paginated on the *collection* row's
   * (created_at, id) rather than the memory's.
   *
   * Removed and flagged memories drop out because the join is filtered to
   * published — a moderated reel must disappear from every surface at once,
   * including the tabs of people who had already saved it.
   */
  private async collectionFeed(
    entity: typeof MemoryLike | typeof MemorySave,
    userId: string,
    rawLimit?: number,
    rawCursor?: string,
  ): Promise<ReelFeedResponseDto> {
    const limit = Math.min(Math.max(rawLimit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const cursor = decodeCursor(rawCursor);

    const qb = this.memories
      .createQueryBuilder('m')
      .innerJoin(
        entity,
        'c',
        '"c"."memory_id" = "m"."id" AND "c"."user_id" = :userId',
        { userId },
      )
      .addSelect('"c"."created_at"', 'collected_at')
      .addSelect('"c"."id"', 'collection_id')
      .where('m.status = :status', { status: 'published' })
      .orderBy('"c"."created_at"', 'DESC')
      .addOrderBy('"c"."id"', 'DESC')
      // `limit`, not `take`: the join is one-to-one on a unique pair, so the
      // distinct-id subquery `take` would build is pure overhead — and it would
      // drop the raw collection columns the cursor is derived from.
      .limit(limit + 1);

    if (cursor) {
      qb.andWhere(
        '("c"."created_at", "c"."id") < (CAST(:cursorCreatedAt AS timestamptz), CAST(:cursorId AS uuid))',
        { cursorCreatedAt: cursor.createdAt, cursorId: cursor.id },
      );
    }

    const { entities, raw } = await qb.getRawAndEntities<{
      collected_at: Date | string;
      collection_id: string;
    }>();

    const hasMore = entities.length > limit;
    const page = hasMore ? entities.slice(0, limit) : entities;
    const lastRaw = hasMore ? raw[limit - 1] : null;

    return {
      data: await this.hydrate(page, userId),
      nextCursor: lastRaw
        ? encodeCursor({
            createdAt:
              lastRaw.collected_at instanceof Date
                ? lastRaw.collected_at
                : new Date(lastRaw.collected_at),
            id: lastRaw.collection_id,
          })
        : null,
    };
  }

  /** Batch-loads authors, properties and the viewer's likes/saves so a page of
   *  N reels costs four queries, not 4N. */
  private async hydrate(
    page: StayMemory[],
    viewerId: string | null,
  ): Promise<ReelDto[]> {
    if (page.length === 0) return [];

    const authorIds = [...new Set(page.map((m) => m.authorId))];
    const propertyIds = [...new Set(page.map((m) => m.propertyId))];
    const memoryIds = page.map((m) => m.id);

    const [authors, properties, likedIds, savedIds] = await Promise.all([
      this.users.find({
        where: { id: In(authorIds) },
        select: [
          'id',
          'firstName',
          'lastName',
          'preferredName',
          'profilePhotoUrl',
        ],
      }),
      this.properties.find({
        where: { id: In(propertyIds) },
        select: ['id', 'title', 'city', 'state'],
      }),
      this.likedMemoryIds(viewerId, memoryIds),
      this.savedMemoryIds(viewerId, memoryIds),
    ]);

    const authorById = new Map(authors.map((u) => [u.id, u]));
    const propertyById = new Map(properties.map((p) => [p.id, p]));

    return page.map((m) => {
      const author = authorById.get(m.authorId);
      const property = propertyById.get(m.propertyId);

      return {
        id: m.id,
        caption: m.caption,
        // Video first: the reel player leads with the clip, and a memory may
        // legitimately mix photos in after it.
        media: [...m.media].sort((a, b) =>
          a.type === b.type ? 0 : a.type === 'video' ? -1 : 1,
        ),
        likeCount: m.likeCount,
        viewerHasLiked: likedIds.has(m.id),
        viewerHasSaved: savedIds.has(m.id),
        author: {
          id: m.authorId,
          name: resolveDisplayName(author),
          profilePhotoUrl: author?.profilePhotoUrl ?? null,
        },
        property: property
          ? {
              id: property.id,
              title: property.title ?? null,
              city: property.city ?? null,
              state: property.state ?? null,
            }
          : null,
        createdAt: m.createdAt,
      };
    });
  }

  private async likedMemoryIds(
    viewerId: string | null,
    memoryIds: string[],
  ): Promise<Set<string>> {
    if (!viewerId || memoryIds.length === 0) return new Set();

    const rows = await this.likes.find({
      where: { userId: viewerId, memoryId: In(memoryIds) },
      select: ['memoryId'],
    });
    return new Set(rows.map((r) => r.memoryId));
  }

  private async savedMemoryIds(
    viewerId: string | null,
    memoryIds: string[],
  ): Promise<Set<string>> {
    if (!viewerId || memoryIds.length === 0) return new Set();

    const rows = await this.saves.find({
      where: { userId: viewerId, memoryId: In(memoryIds) },
      select: ['memoryId'],
    });
    return new Set(rows.map((r) => r.memoryId));
  }

  /**
   * Idempotent. A second like from the same user is a no-op rather than an
   * error — clients retry, and double-taps race.
   */
  async like(
    userId: string,
    memoryId: string,
  ): Promise<{ liked: boolean; likeCount: number }> {
    await this.assertVisible(memoryId);

    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .insert()
        .into(MemoryLike)
        .values({ memoryId, userId })
        // ON CONFLICT DO NOTHING against UQ_memory_likes_memory_user.
        .orIgnore()
        .execute();

      const inserted = (result.raw as unknown[]).length > 0;
      if (inserted) {
        // Atomic increment. A read-modify-write here would lose likes whenever
        // two users tapped the same reel at the same moment.
        await manager.increment(StayMemory, { id: memoryId }, 'likeCount', 1);
      }

      return { liked: true, likeCount: await this.countOf(manager, memoryId) };
    });
  }

  /** Idempotent in the same way: unliking something you never liked is fine. */
  async unlike(
    userId: string,
    memoryId: string,
  ): Promise<{ liked: boolean; likeCount: number }> {
    return this.dataSource.transaction(async (manager) => {
      const result = await manager.delete(MemoryLike, { memoryId, userId });

      if (result.affected) {
        // GREATEST(...,0): the counter is a denormalization and must never be
        // driven negative by a double-delete or a historical drift.
        await manager.query(
          `UPDATE "stay_memories" SET "like_count" = GREATEST("like_count" - 1, 0) WHERE "id" = $1`,
          [memoryId],
        );
      }

      return { liked: false, likeCount: await this.countOf(manager, memoryId) };
    });
  }

  /**
   * Bookmark a reel. Idempotent for the same reason `like` is — and, unlike a
   * like, there is no counter to keep in step, so a single ON CONFLICT DO
   * NOTHING insert is the whole operation.
   */
  async save(userId: string, memoryId: string): Promise<{ saved: boolean }> {
    await this.assertVisible(memoryId);

    await this.saves
      .createQueryBuilder()
      .insert()
      .into(MemorySave)
      .values({ memoryId, userId })
      // ON CONFLICT DO NOTHING against UQ_memory_saves_memory_user.
      .orIgnore()
      .execute();

    return { saved: true };
  }

  /**
   * Remove a bookmark. No visibility check: a reel that has since been removed
   * by moderation must still be un-saveable, or the row would be stuck in the
   * user's list forever.
   */
  async unsave(userId: string, memoryId: string): Promise<{ saved: boolean }> {
    await this.saves.delete({ memoryId, userId });
    return { saved: false };
  }

  /**
   * File a report against a reel. Delegates to `ReportsService` so reel
   * reports land in the same moderation queue, with the same duplicate guard
   * and the same audit trail as message and user reports.
   */
  report(
    userId: string,
    memoryId: string,
    dto: ReportReelDto,
  ): Promise<Report> {
    return this.reports.create(userId, {
      memoryId,
      category: dto.category,
      body: dto.body,
      screenshots: dto.screenshots,
    });
  }

  private async countOf(
    manager: { query: (sql: string, params: unknown[]) => Promise<unknown[]> },
    memoryId: string,
  ): Promise<number> {
    const rows = (await manager.query(
      `SELECT "like_count" FROM "stay_memories" WHERE "id" = $1`,
      [memoryId],
    )) as { like_count: number | string }[];
    return rows.length ? Number(rows[0].like_count) : 0;
  }

  /**
   * Fire-and-forget view record. Reels generate a view per swipe, so this is
   * deliberately the cheapest possible write and never blocks the response.
   */
  async recordView(
    memoryId: string,
    viewerId: string | null,
    sessionId?: string | null,
  ): Promise<void> {
    const memory = await this.memories.findOne({
      where: { id: memoryId },
      select: ['id', 'authorId', 'propertyId', 'status'],
    });
    if (!memory || memory.status !== 'published') return;

    const property = await this.properties.findOne({
      where: { id: memory.propertyId },
      select: ['id', 'ownerId'],
    });

    void this.analytics.track({
      eventType: UserEventType.memory_view,
      actorId: viewerId,
      sessionId: sessionId ?? null,
      subjectType: 'memory',
      subjectId: memory.id,
      ownerId: property?.ownerId ?? null,
      data: { propertyId: memory.propertyId },
    });
  }

  private async assertVisible(memoryId: string): Promise<void> {
    const memory = await this.memories.findOne({
      where: { id: memoryId },
      select: ['id', 'status'],
    });
    if (!memory || memory.status !== 'published') {
      throw new NotFoundException('Reel not found');
    }
  }
}
