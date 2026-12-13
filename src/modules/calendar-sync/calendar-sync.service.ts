import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { AvailabilityService } from '../../availability/availability.service';
import { PropertyCalendar } from '../properties/entities/property-calendar.entity';
import { Property } from '../properties/entities/property.entity';
import { PropertiesService } from '../properties/properties.service';
import { CalendarExportToken } from './entities/calendar-export-token.entity';
import { CalendarFarmToken } from './entities/calendar-farm-token.entity';
import { CalendarFeedBlock } from './entities/calendar-feed-block.entity';
import { CalendarFeedTarget } from './entities/calendar-feed-target.entity';
import { CalendarFeed } from './entities/calendar-feed.entity';
import { fetchCalendar, FeedUrlError, normalizeFeedUrl } from './feed-url';
import {
  addDays,
  buildCalendar,
  datesToRanges,
  parseBusyRanges,
  type BusyRange,
  type ExportEvent,
} from './ical';

/** Where hosts copy their RideJoy calendar links from (served by the website). */
export const CALENDAR_LINK_BASE = 'https://www.ridejoy.com/calendar';

const MAX_FEEDS_PER_HOST = 40;
/** Past dates still published, so a stay in progress keeps showing. */
const EXPORT_PAST_DAYS = 30;
/** How far ahead we publish and keep imported dates. */
const HORIZON_DAYS = 730;
const MAX_RANGES_PER_FEED = 3000;

export interface FeedView {
  id: string;
  name: string;
  url: string;
  units: number | null;
  propertyIds: string[];
  lastSyncedAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
  eventCount: number;
}

export interface CalendarSyncView {
  exportUrl: string;
  unitsTotal: number;
  feeds: FeedView[];
}

export interface FarmCalendarView {
  farmUrl: string;
  listings: {
    id: string;
    title: string;
    status: string;
    unitsTotal: number;
    exportUrl: string;
  }[];
  feeds: FeedView[];
}

interface FeedInput {
  name: string;
  url: string;
  units?: number | null;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

const newToken = () => randomBytes(24).toString('base64url');

@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger(CalendarSyncService.name);
  private running = false;

  constructor(
    @InjectRepository(CalendarFeed)
    private readonly feeds: Repository<CalendarFeed>,
    @InjectRepository(CalendarFeedTarget)
    private readonly targets: Repository<CalendarFeedTarget>,
    @InjectRepository(CalendarExportToken)
    private readonly tokens: Repository<CalendarExportToken>,
    @InjectRepository(CalendarFarmToken)
    private readonly farmTokens: Repository<CalendarFarmToken>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(PropertyCalendar)
    private readonly calendar: Repository<PropertyCalendar>,
    private readonly propertiesService: PropertiesService,
    private readonly availability: AvailabilityService,
    private readonly dataSource: DataSource,
  ) {}

  // ── Shared helpers ─────────────────────────────────────────────────────────

  private async ownedProperty(
    userId: string,
    propertyId: string,
  ): Promise<Property> {
    const property = await this.properties.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Listing not found');
    await this.propertiesService.checkOwnershipOrCoHost(property, userId);
    return property;
  }

  private async listingToken(
    propertyId: string,
    fresh = false,
  ): Promise<string> {
    const existing = await this.tokens.findOne({ where: { propertyId } });
    if (existing && !fresh) return existing.token;
    const token = newToken();
    await this.tokens.save({ propertyId, token });
    return token;
  }

  private async farmToken(ownerId: string, fresh = false): Promise<string> {
    const existing = await this.farmTokens.findOne({ where: { ownerId } });
    if (existing && !fresh) return existing.token;
    const token = newToken();
    await this.farmTokens.save({ ownerId, token });
    return token;
  }

  private cleanUnits(units: unknown): number | null {
    if (units === null || units === undefined || units === '') return null;
    const n = Math.floor(Number(units));
    return Number.isFinite(n) && n >= 1 ? n : null;
  }

  private cleanUrl(raw: string): string {
    let url: string;
    try {
      url = normalizeFeedUrl(raw).toString();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (url.startsWith(CALENDAR_LINK_BASE)) {
      throw new BadRequestException(
        'That’s a RideJoy link. Paste it into the other site, and paste the other site’s link here.',
      );
    }
    return url;
  }

  private async views(list: CalendarFeed[]): Promise<FeedView[]> {
    if (!list.length) return [];
    const rows = await this.targets.find({
      where: { feedId: In(list.map((f) => f.id)) },
    });
    return list.map((f) => ({
      id: f.id,
      name: f.name,
      url: f.url,
      units: f.units,
      propertyIds: rows
        .filter((r) => r.feedId === f.id)
        .map((r) => r.propertyId),
      lastSyncedAt: f.lastSyncedAt ? f.lastSyncedAt.toISOString() : null,
      lastStatus: f.lastStatus,
      lastError: f.lastError,
      eventCount: f.eventCount,
    }));
  }

  private async view(f: CalendarFeed): Promise<FeedView> {
    return (await this.views([f]))[0];
  }

  private async feedsFor(propertyIds: string[]): Promise<CalendarFeed[]> {
    if (!propertyIds.length) return [];
    const rows = await this.targets.find({
      where: { propertyId: In(propertyIds) },
    });
    const ids = Array.from(new Set(rows.map((r) => r.feedId)));
    if (!ids.length) return [];
    return this.feeds.find({
      where: { id: In(ids) },
      order: { createdAt: 'ASC' },
    });
  }

  private async createFeed(
    propertyIds: string[],
    input: FeedInput,
  ): Promise<CalendarFeed> {
    const feed = await this.feeds.save(
      this.feeds.create({
        propertyId: propertyIds[0],
        name: input.name.trim().slice(0, 60) || 'Other calendar',
        url: this.cleanUrl(input.url),
        units: this.cleanUnits(input.units),
        eventCount: 0,
      }),
    );
    await this.targets.insert(
      propertyIds.map((propertyId) => ({ feedId: feed.id, propertyId })),
    );
    return this.syncFeed(feed);
  }

  // ── One listing (the listing's own page, and the app) ─────────────────────

  async get(userId: string, propertyId: string): Promise<CalendarSyncView> {
    const property = await this.ownedProperty(userId, propertyId);
    const [token, list] = await Promise.all([
      this.listingToken(propertyId),
      this.feedsFor([propertyId]),
    ]);
    return {
      exportUrl: `${CALENDAR_LINK_BASE}/${token}.ics`,
      unitsTotal: Math.max(1, property.unitsTotal ?? 1),
      feeds: await this.views(list),
    };
  }

  async resetLink(
    userId: string,
    propertyId: string,
  ): Promise<CalendarSyncView> {
    await this.ownedProperty(userId, propertyId);
    await this.listingToken(propertyId, true);
    return this.get(userId, propertyId);
  }

  async addFeed(
    userId: string,
    propertyId: string,
    input: FeedInput,
  ): Promise<FeedView> {
    await this.ownedProperty(userId, propertyId);
    await this.assertRoom([propertyId]);
    return this.view(await this.createFeed([propertyId], input));
  }

  private async listingFeed(
    propertyId: string,
    feedId: string,
  ): Promise<CalendarFeed> {
    const target = await this.targets.findOne({
      where: { feedId, propertyId },
    });
    const feed = target
      ? await this.feeds.findOne({ where: { id: feedId } })
      : null;
    if (!feed) throw new NotFoundException('Calendar not found');
    return feed;
  }

  async updateFeed(
    userId: string,
    propertyId: string,
    feedId: string,
    input: { name?: string; units?: number | null },
  ): Promise<FeedView> {
    await this.ownedProperty(userId, propertyId);
    const feed = await this.listingFeed(propertyId, feedId);
    if (input.name !== undefined)
      feed.name = input.name.trim().slice(0, 60) || feed.name;
    if (input.units !== undefined) feed.units = this.cleanUnits(input.units);
    return this.view(await this.feeds.save(feed));
  }

  /** From one listing's page, unlinking stops that calendar blocking this listing only. */
  async removeFeed(
    userId: string,
    propertyId: string,
    feedId: string,
  ): Promise<void> {
    await this.ownedProperty(userId, propertyId);
    await this.listingFeed(propertyId, feedId);
    await this.dataSource.transaction(async (m) => {
      await m.delete(CalendarFeedTarget, { feedId, propertyId });
      await m.delete(CalendarFeedBlock, { feedId, propertyId });
      const left = await m.count(CalendarFeedTarget, { where: { feedId } });
      if (!left) await m.delete(CalendarFeed, { id: feedId });
    });
  }

  async syncNow(
    userId: string,
    propertyId: string,
    feedId: string,
  ): Promise<FeedView> {
    await this.ownedProperty(userId, propertyId);
    return this.view(
      await this.syncFeed(await this.listingFeed(propertyId, feedId)),
    );
  }

  // ── The whole farm (the host's calendar page) ──────────────────────────────

  private ownerListings(userId: string): Promise<Property[]> {
    return this.properties.find({
      where: { ownerId: userId, deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });
  }

  private async assertOwnsAll(
    userId: string,
    propertyIds: string[],
  ): Promise<string[]> {
    const ids = Array.from(new Set(propertyIds.filter(Boolean)));
    if (!ids.length) {
      throw new BadRequestException(
        'Choose at least one listing this calendar should block.',
      );
    }
    const owned = await this.properties.count({
      where: { id: In(ids), ownerId: userId, deletedAt: IsNull() },
    });
    if (owned !== ids.length) {
      throw new ForbiddenException(
        'You can only link calendars to your own listings.',
      );
    }
    return ids;
  }

  private async assertRoom(propertyIds: string[]): Promise<void> {
    const first = await this.properties.findOne({
      where: { id: propertyIds[0] },
    });
    if (!first) return;
    const mine = await this.ownerListings(first.ownerId);
    const count = (await this.feedsFor(mine.map((p) => p.id))).length;
    if (count >= MAX_FEEDS_PER_HOST) {
      throw new BadRequestException(
        `You can link up to ${MAX_FEEDS_PER_HOST} calendars.`,
      );
    }
  }

  private async farmFeed(
    userId: string,
    feedId: string,
  ): Promise<CalendarFeed> {
    const feed = await this.feeds.findOne({ where: { id: feedId } });
    if (!feed) throw new NotFoundException('Calendar not found');
    const rows = await this.targets.find({ where: { feedId } });
    await this.assertOwnsAll(
      userId,
      rows.map((r) => r.propertyId).concat(feed.propertyId),
    );
    return feed;
  }

  async farm(userId: string): Promise<FarmCalendarView> {
    const listings = await this.ownerListings(userId);
    const [farmToken, list, tokens] = await Promise.all([
      this.farmToken(userId),
      this.feedsFor(listings.map((p) => p.id)),
      Promise.all(listings.map((p) => this.listingToken(p.id))),
    ]);
    return {
      farmUrl: `${CALENDAR_LINK_BASE}/${farmToken}.ics`,
      listings: listings.map((p, i) => ({
        id: p.id,
        title: p.title?.trim() || 'Untitled listing',
        status: p.status,
        unitsTotal: Math.max(1, p.unitsTotal ?? 1),
        exportUrl: `${CALENDAR_LINK_BASE}/${tokens[i]}.ics`,
      })),
      feeds: await this.views(list),
    };
  }

  async resetFarmLink(userId: string): Promise<FarmCalendarView> {
    await this.farmToken(userId, true);
    return this.farm(userId);
  }

  async farmAddFeed(
    userId: string,
    input: FeedInput & { propertyIds: string[] },
  ): Promise<FeedView> {
    const ids = await this.assertOwnsAll(userId, input.propertyIds);
    await this.assertRoom(ids);
    return this.view(await this.createFeed(ids, input));
  }

  async farmUpdateFeed(
    userId: string,
    feedId: string,
    input: { name?: string; units?: number | null; propertyIds?: string[] },
  ): Promise<FeedView> {
    const feed = await this.farmFeed(userId, feedId);
    if (input.name !== undefined)
      feed.name = input.name.trim().slice(0, 60) || feed.name;
    if (input.units !== undefined) feed.units = this.cleanUnits(input.units);
    if (input.propertyIds) {
      const ids = await this.assertOwnsAll(userId, input.propertyIds);
      feed.propertyId = ids[0];
      await this.dataSource.transaction(async (m) => {
        await m.delete(CalendarFeedTarget, { feedId });
        await m.insert(
          CalendarFeedTarget,
          ids.map((propertyId) => ({ feedId, propertyId })),
        );
      });
      await this.feeds.save(feed);
      return this.view(await this.syncFeed(feed));
    }
    return this.view(await this.feeds.save(feed));
  }

  async farmRemoveFeed(userId: string, feedId: string): Promise<void> {
    await this.farmFeed(userId, feedId);
    // Its listings and held dates go with it (ON DELETE CASCADE).
    await this.feeds.delete({ id: feedId });
  }

  async farmSyncNow(userId: string, feedId: string): Promise<FeedView> {
    return this.view(await this.syncFeed(await this.farmFeed(userId, feedId)));
  }

  // ── Importing ──────────────────────────────────────────────────────────────

  private async writeBlocks(
    feed: CalendarFeed,
    ranges: BusyRange[],
  ): Promise<void> {
    const from = addDays(today(), -1);
    const until = addDays(today(), HORIZON_DAYS);
    const kept = ranges
      .filter((r) => r.end > from && r.start < until)
      .slice(0, MAX_RANGES_PER_FEED);
    const listingIds = (
      await this.targets.find({ where: { feedId: feed.id } })
    ).map((t) => t.propertyId);
    await this.dataSource.transaction(async (m) => {
      await m.delete(CalendarFeedBlock, { feedId: feed.id });
      const rows = listingIds.flatMap((propertyId) =>
        kept.map((r) => ({
          feedId: feed.id,
          propertyId,
          startDate: r.start < from ? from : r.start,
          endDate: r.end > until ? until : r.end,
        })),
      );
      for (let i = 0; i < rows.length; i += 1000) {
        await m.insert(CalendarFeedBlock, rows.slice(i, i + 1000));
      }
    });
    feed.eventCount = kept.length;
  }

  /**
   * Reads one linked calendar and replaces the dates it holds on every listing
   * it blocks. When the other site can't be reached, the dates we already hold
   * stay held: a failed read must never open up dates booked elsewhere.
   */
  async syncFeed(feed: CalendarFeed): Promise<CalendarFeed> {
    try {
      const ics = await fetchCalendar(feed.url);
      await this.writeBlocks(feed, parseBusyRanges(ics));
      feed.lastStatus = 'ok';
      feed.lastError = null;
    } catch (e) {
      feed.lastStatus = 'error';
      feed.lastError = (
        e instanceof FeedUrlError
          ? e.message
          : 'Something went wrong reading that calendar. We’ll keep trying.'
      ).slice(0, 300);
      if (!(e instanceof FeedUrlError)) {
        this.logger.warn(`Calendar ${feed.id} failed: ${(e as Error).message}`);
      }
    }
    feed.lastSyncedAt = new Date();
    return this.feeds.save(feed);
  }

  /** Every linked calendar, every 30 minutes. */
  @Cron('*/30 * * * *')
  async syncAll(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const all = await this.feeds.find({ order: { lastSyncedAt: 'ASC' } });
      const queue = [...all];
      const worker = async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          await this.syncFeed(f).catch(() => undefined);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (all.length) this.logger.log(`Synced ${all.length} linked calendars`);
    } finally {
      this.running = false;
    }
  }

  // ── Publishing ─────────────────────────────────────────────────────────────

  /** `<token>.ics` → one listing's taken dates, or a host's whole-farm bookings. */
  async exportCalendar(file: string): Promise<string | null> {
    const token = file.replace(/\.ics$/i, '');
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
    const listing = await this.tokens.findOne({ where: { token } });
    if (listing) return this.listingCalendar(listing.propertyId);
    const farm = await this.farmTokens.findOne({ where: { token } });
    if (farm) return this.farmCalendar(farm.ownerId);
    return null;
  }

  /**
   * The listing's dates that are taken on RideJoy, for other sites to import:
   * nights with no unit left and dates the host blocked. Dates held only by
   * the host's other calendars are left out, or each platform would echo the
   * other's bookings back forever. No guest details, ever.
   */
  private async listingCalendar(propertyId: string): Promise<string | null> {
    const property = await this.properties.findOne({
      where: { id: propertyId },
    });
    if (!property) return null;

    const from = addDays(today(), -EXPORT_PAST_DAYS);
    const until = addDays(today(), HORIZON_DAYS);
    const unitsTotal = Math.max(1, property.unitsTotal ?? 1);

    const [usage, hostBlocks] = await Promise.all([
      this.availability.getDailyUsage(property.id, from, until, {
        excludeLinkedCalendars: true,
      }),
      this.calendar
        .createQueryBuilder('cal')
        .select('cal.date')
        .where('cal.propertyId = :id', { id: property.id })
        .andWhere('cal.isBlocked = true')
        .andWhere('cal.isAutoBlocked = false')
        .andWhere('cal.date >= :from', { from })
        .andWhere('cal.date < :until', { until })
        .getMany(),
    ]);

    const blocked = new Set(
      hostBlocks.map((c) => new Date(c.date).toISOString().slice(0, 10)),
    );
    const full = usage
      .filter((d) => d.units >= unitsTotal && !blocked.has(d.date))
      .map((d) => d.date);

    const events: ExportEvent[] = [
      ...datesToRanges(full).map((r) => ({
        ...r,
        uid: `booked-${r.start}-${property.id}@ridejoy.com`,
        summary: 'Booked on RideJoy',
      })),
      ...datesToRanges(blocked).map((r) => ({
        ...r,
        uid: `blocked-${r.start}-${property.id}@ridejoy.com`,
        summary: 'Not available (RideJoy)',
      })),
    ].sort((a, b) => a.start.localeCompare(b.start));

    return buildCalendar(`RideJoy: ${property.title ?? 'Listing'}`, events);
  }

  /**
   * Every RideJoy booking and request across the host's listings, for their
   * own Google or Apple Calendar. Says what was booked and how much, never the
   * traveler's name or contact details.
   */
  private async farmCalendar(ownerId: string): Promise<string> {
    const from = addDays(today(), -EXPORT_PAST_DAYS);
    const rows: FarmBookingRow[] = await this.dataSource.query(
      `
      SELECT b.id,
             to_char(b.check_in_date, 'YYYY-MM-DD')  AS check_in,
             to_char(b.check_out_date, 'YYYY-MM-DD') AS check_out,
             b.status,
             b.units_count AS units,
             b.guest_count AS guests,
             (b.horse_count + b.guest_horse_count) AS horses,
             b.slot_start_time AS slot,
             p.title,
             p.units_total
      FROM bookings b
      JOIN properties p ON p.id = b.property_id
      WHERE p.owner_id = $1
        AND p.deleted_at IS NULL
        AND b.status IN ('awaiting_host', 'confirmed', 'completed')
        AND b.check_in_date IS NOT NULL
        AND b.check_out_date >= $2::date
      ORDER BY b.check_in_date
      LIMIT 3000
      `,
      [ownerId, from],
    );
    return buildCalendar('RideJoy bookings', rows.map(farmEvent));
  }
}

export interface FarmBookingRow {
  id: string;
  check_in: string;
  check_out: string | null;
  status: string;
  units: number;
  guests: number;
  horses: number;
  slot: string | null;
  title: string | null;
  units_total: number;
}

/** "Request: Covered Stalls (2 of 10, 2 horses, 1 guest)". */
export function farmEvent(r: FarmBookingRow): ExportEvent {
  const n = (v: number) => Number(v) || 0;
  const plural = (count: number, word: string) =>
    `${count} ${word}${count === 1 ? '' : 's'}`;
  const bits = [
    n(r.units_total) > 1 ? `${n(r.units)} of ${n(r.units_total)}` : null,
    n(r.horses) > 0 ? plural(n(r.horses), 'horse') : null,
    plural(n(r.guests), 'guest'),
    r.slot ? `at ${r.slot}` : null,
  ].filter(Boolean);
  const end =
    r.check_out && r.check_out > r.check_in
      ? r.check_out
      : addDays(r.check_in, 1);
  return {
    start: r.check_in,
    end,
    uid: `booking-${r.id}@ridejoy.com`,
    summary: `${r.status === 'awaiting_host' ? 'Request: ' : ''}${r.title?.trim() || 'RideJoy booking'} (${bits.join(', ')})`,
  };
}
