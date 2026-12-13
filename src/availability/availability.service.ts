import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

/**
 * Which booking statuses consume inventory.
 *
 * `pending` is conditional — it only holds inventory while its soft-hold is
 * still live (`hold_expires_at > now()`), so an abandoned checkout frees the
 * dates the moment the countdown lapses. The committed statuses hold
 * unconditionally.
 *
 * This list is the single definition for every availability decision in the
 * app (create, confirm, search, calendar sync). Before this existed the four
 * sites disagreed: create-time omitted `completed`, confirm-time included it,
 * and search counted expired `pending` holds as if they were live.
 */
export const COMMITTED_BOOKING_STATUSES = [
  'awaiting_host',
  'confirmed',
  'completed',
] as const;

/** SQL predicate for "this booking row is currently holding inventory". */
export const HOLDS_INVENTORY_SQL = `(
  b.status IN ('awaiting_host', 'confirmed', 'completed')
  OR (b.status = 'pending' AND b.hold_expires_at > now())
)`;

/**
 * Units a listing's linked calendars (Airbnb, VRBO, Hipcamp…) hold on one
 * night. A calendar set to block the whole listing counts as more than any
 * listing has, so the night reads as full. `propertyExpr` and `nightExpr` are
 * SQL expressions for the listing id and the night being checked.
 */
/**
 * "The whole listing": more units than anything holds, including the
 * unlimited capacity a time-slot experience is checked with.
 */
export const WHOLE_LISTING_UNITS = Number.MAX_SAFE_INTEGER;

export const LINKED_CALENDAR_UNITS_SQL = (
  propertyExpr: string,
  nightExpr: string,
): string => `(
  SELECT COALESCE(SUM(COALESCE(cf.units::bigint, ${WHOLE_LISTING_UNITS}::bigint)), 0)
  FROM calendar_feed_blocks cfb
  JOIN calendar_feeds cf ON cf.id = cfb.feed_id
  WHERE cfb.property_id = ${propertyExpr}
    AND cfb.start_date <= ${nightExpr}
    AND cfb.end_date > ${nightExpr}
)`;

/**
 * The availability modes a host can pick for a listing
 * (`properties.availability_type`). Mirrors `AvailabilityType` on the property
 * entity, redeclared here so the availability layer keeps no dependency on the
 * properties module.
 */
export const OPT_IN_AVAILABILITY = 'select_dates';
export const SEASONAL_AVAILABILITY = [
  'seasonally_available',
  'seasonally_except',
] as const;

/**
 * The day-experience scheduling model (`properties.amenities.schedulingModel`).
 * When present it decides which dates are open, ahead of `availability_type`,
 * which the day-experience form does not ask about.
 *
 *   fixed_schedule         — only dates the host picked (same rule as select_dates)
 *   recurring_availability — the chosen weekdays, every week, with no end date
 *   request_to_book        — every date is open, but each booking needs approval
 */
export const SchedulingModel = {
  fixedSchedule: 'fixed_schedule',
  recurringAvailability: 'recurring_availability',
  requestToBook: 'request_to_book',
} as const;

const SCHEDULING_MODELS: readonly string[] = Object.values(SchedulingModel);

/**
 * The listing's scheduling model, or null when unset or unrecognised.
 *
 * The mobile app saves it as `amenities.availabilityTypeDayExp`; the listing
 * config names it `schedulingModel`. Both are read, config key first — the SQL
 * twin in `hostOpenSql` COALESCEs them in the same order.
 */
export function schedulingModelOf(property: {
  amenities?: unknown;
}): string | null {
  const amenities = property.amenities;
  if (!amenities || typeof amenities !== 'object') return null;
  const record = amenities as Record<string, unknown>;
  const model = record.schedulingModel ?? record.availabilityTypeDayExp;
  return typeof model === 'string' && SCHEDULING_MODELS.includes(model)
    ? model
    : null;
}

const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

/**
 * The weekdays (0 = Sunday) of a recurring schedule, from
 * `properties.details.recurringSchedule.weekdays`.
 *
 * Matches on the first three letters, so "sunday", "Sun" and "SUN" all work —
 * the SQL twin in `hostOpenSql` does the same. Empty means nothing was
 * configured, which callers treat as "closes nothing" rather than "closes
 * everything", so a half-saved listing does not go dark.
 */
export function recurringWeekdaysOf(property: { details?: unknown }): number[] {
  const details = property.details;
  if (!details || typeof details !== 'object') return [];
  const schedule = (details as Record<string, unknown>).recurringSchedule;
  if (!schedule || typeof schedule !== 'object') return [];
  const weekdays = (schedule as Record<string, unknown>).weekdays;
  if (!Array.isArray(weekdays)) return [];

  const days = new Set<number>();
  for (const w of weekdays) {
    if (typeof w !== 'string') continue;
    const index = WEEKDAY_INDEX[w.trim().slice(0, 3).toLowerCase()];
    if (index !== undefined) days.add(index);
  }
  return [...days].sort();
}

/** One recurring day-experience time slot, with its own guest ceiling. */
export interface ExperienceSlot {
  /** HH:MM */
  startTime: string;
  /** HH:MM */
  endTime: string;
  maxGuests: number;
}

/**
 * The day-experience recurring time slots, from
 * `properties.details.recurringSchedule.slots`.
 *
 * Mirrors `recurringWeekdaysOf` — same jsonb shape, same "missing/malformed
 * reads as none configured" rule. An empty result means this listing has no
 * slots, so callers fall back to the listing-level guest/unit gates exactly
 * as before slots existed.
 */
export function experienceSlotsOf(property: {
  details?: unknown;
}): ExperienceSlot[] {
  const details = property.details;
  if (!details || typeof details !== 'object') return [];
  const schedule = (details as Record<string, unknown>).recurringSchedule;
  if (!schedule || typeof schedule !== 'object') return [];
  const slots = (schedule as Record<string, unknown>).slots;
  if (!Array.isArray(slots)) return [];

  const out: ExperienceSlot[] = [];
  for (const raw of slots) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    if (
      typeof s.startTime === 'string' &&
      typeof s.endTime === 'string' &&
      typeof s.maxGuests === 'number' &&
      s.maxGuests > 0
    ) {
      out.push({
        startTime: s.startTime,
        endTime: s.endTime,
        maxGuests: s.maxGuests,
      });
    }
  }
  return out;
}

/** The host-side half of availability: which dates the host opened at all. */
export interface OpenWindow {
  id: string;
  /** Read for `schedulingModel`; see `schedulingModelOf`. */
  amenities?: unknown;
  /** Read for `recurringSchedule.weekdays`; see `recurringWeekdaysOf`. */
  details?: unknown;
  availabilityType: string | null;
  /** YYYY-MM-DD, inclusive. */
  seasonStart: string | null;
  /** YYYY-MM-DD, inclusive. */
  seasonEnd: string | null;
  /**
   * Season repeats every year — compare month/day and ignore the year.
   *
   * A recurring season may WRAP the new year (Nov 1 → Feb 28), in which case
   * the open set is two pieces, `>= start` OR `<= end`, rather than one range.
   * Both dialects below handle that; comparing zero-padded `MM-DD` strings
   * sorts correctly, so no date arithmetic is needed.
   */
  seasonRecurring?: boolean | null;
}

/**
 * SQL predicate for "the host has opened every night in [:openFrom, :openTo)".
 *
 * Uses CAST(...) rather than `::date`: TypeORM's named-parameter parser reads
 * the `:date` in `::date` as a placeholder. `alias` is the property alias in
 * the surrounding query. Keep this in step
 * with `closedDates()` below — they are one rule in two dialects, and search
 * offering dates that checkout rejects is the bug the pair exists to prevent.
 */
export const hostOpenSql = (alias = 'property') => `(
  CASE COALESCE(
    ${alias}.amenities->>'schedulingModel',
    ${alias}.amenities->>'availabilityTypeDayExp'
  )
    WHEN 'request_to_book' THEN true
    WHEN 'recurring_availability' THEN ${recurringOpenSql(alias)}
    WHEN 'fixed_schedule' THEN ${selectDatesOpenSql(alias)}
    ELSE ${availabilityTypeOpenSql(alias)}
  END
)`;

/**
 * Every night in range falls on one of the listing's recurring weekdays.
 * Nothing configured (or not an array) reads as open, like a half-set season.
 * Weekday names match on their first three letters, as `recurringWeekdaysOf`.
 */
const recurringOpenSql = (alias: string) => `(
  CASE
    WHEN jsonb_typeof(${alias}.details->'recurringSchedule'->'weekdays') = 'array'
    THEN CASE
      WHEN jsonb_array_length(${alias}.details->'recurringSchedule'->'weekdays') = 0
      THEN true
      ELSE NOT EXISTS (
        SELECT 1
        FROM generate_series(
          CAST(:openFrom AS date),
          CAST(:openTo AS date) - INTERVAL '1 day',
          INTERVAL '1 day'
        ) AS night(day)
        WHERE NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(${alias}.details->'recurringSchedule'->'weekdays') AS wd(v)
          WHERE lower(left(wd.v, 3)) = lower(to_char(night.day, 'Dy'))
        )
      )
    END
    ELSE true
  END
)`;

/** Every night in range has a calendar row the host explicitly opened. */
const selectDatesOpenSql = (alias: string) => `(
  NOT EXISTS (
    SELECT 1
    FROM generate_series(
      CAST(:openFrom AS date),
      CAST(:openTo AS date) - INTERVAL '1 day',
      INTERVAL '1 day'
    ) AS night(day)
    WHERE NOT EXISTS (
      SELECT 1 FROM property_calendars pc
      WHERE pc.property_id = ${alias}.id
        AND pc.date = night.day
        AND pc.is_available = true
    )
  )
)`;

/** The original rule, for listings with no scheduling model. */
const availabilityTypeOpenSql = (alias: string) => `(
  ${alias}.availability_type IS NULL
  OR ${alias}.availability_type IN ('always_available', 'always_except')
  OR (
    ${alias}.availability_type IN ('seasonally_available', 'seasonally_except')
    AND (
      ${alias}.season_start IS NULL
      OR ${alias}.season_end IS NULL
      OR (
        NOT COALESCE(${alias}.season_recurring, true)
        AND ${alias}.season_start <= CAST(:openFrom AS date)
        AND ${alias}.season_end >= CAST(:openTo AS date) - INTERVAL '1 day'
      )
      OR (
        COALESCE(${alias}.season_recurring, true)
        AND NOT EXISTS (
          SELECT 1
          FROM generate_series(
            CAST(:openFrom AS date),
            CAST(:openTo AS date) - INTERVAL '1 day',
            INTERVAL '1 day'
          ) AS night(day)
          WHERE NOT (
            CASE
              WHEN to_char(${alias}.season_start, 'MM-DD')
                 <= to_char(${alias}.season_end, 'MM-DD')
              THEN to_char(night.day, 'MM-DD')
                     BETWEEN to_char(${alias}.season_start, 'MM-DD')
                         AND to_char(${alias}.season_end, 'MM-DD')
              ELSE to_char(night.day, 'MM-DD')
                     >= to_char(${alias}.season_start, 'MM-DD')
                OR to_char(night.day, 'MM-DD')
                     <= to_char(${alias}.season_end, 'MM-DD')
            END
          )
        )
      )
    )
  )
  OR (
    ${alias}.availability_type = 'select_dates'
    AND ${selectDatesOpenSql(alias)}
  )
)`;

/** Which capacity gate rejected a request. */
export type CapacityGate =
  | 'units'
  | 'guests_per_unit'
  | 'guests'
  | 'min_guests'
  | 'horses'
  | 'slot_guests';

export interface CapacityRequest {
  propertyId: string;
  /** YYYY-MM-DD, inclusive. */
  checkInDate: string;
  /** YYYY-MM-DD, exclusive (half-open range, same as the rest of the app). */
  checkOutDate: string;
  /** Rooms / cabins / stalls this booking occupies. */
  units: number;
  guests: number;
  horses: number;
  /** Ignore this booking when summing — used at confirm time for the row being confirmed. */
  excludeBookingId?: string | null;
}

export interface PropertyCapacity {
  unitsTotal: number;
  /**
   * Did the host actually set `units_total`, or is this the legacy default?
   *
   * `unitsTotal` is coerced to at least 1, which erases the difference between
   * "this listing has one room" and "this listing never said". That matters
   * only for over-capacity conversion: without this flag every listing that
   * predates the units field would appear to have a host-set maximum of 1, and
   * a routine 2-unit booking would be sent to the host for approval against a
   * number they never typed.
   */
  unitsDeclared: boolean;
  /** null → gate disabled. */
  guestCapacity: number | null;
  /** Fewest guests the host will take on one booking. null → gate disabled. */
  minGuestCapacity: number | null;
  /** null → gate disabled. */
  guestsPerUnit: number | null;
  /** null → gate disabled. */
  numberOfHorses: number | null;
}

/**
 * Why a request did not fit.
 *
 * `static` — it exceeds a number the host set, and would fail on a completely
 * empty calendar. No amount of waiting frees it up, but the host could choose
 * to make room, so this is the only kind worth asking them about.
 *
 * `availability` — it fits the listing, but other bookings have taken the
 * dates. The host cannot conjure the space, so this stays a refusal.
 */
export type CapacityBreach = 'static' | 'availability';

/** One static ceiling a request breaches, before anything else is counted. */
export interface StaticBreach {
  gate: CapacityGate;
  /** The number the host configured. */
  limit: number;
  /** What this booking asked for on that gate. */
  requested: number;
  /** Can this be sent to the host for approval, or must it be refused? */
  convertible: boolean;
  reason: string;
}

export type CapacityResult =
  | { ok: true }
  | {
      ok: false;
      gate: CapacityGate;
      breach: CapacityBreach;
      date: string;
      reason: string;
      /** Present on a `static` breach. */
      limit?: number;
      requested?: number;
    };

interface UsageRow {
  day: string;
  units: string;
  guests: string;
  horses: string;
}

/** Per-date inventory already consumed on a property. */
export interface DailyUsage {
  date: string;
  units: number;
  guests: number;
  horses: number;
}

/**
 * Capacity accounting for multi-unit properties.
 *
 * A property used to be all-or-nothing: one booking of any size consumed the
 * whole place, so the first guest to book a 10-stall barn sold out the other
 * nine. Availability is now a per-date sum against four gates rather than a
 * boolean "is there any overlapping booking".
 *
 * `units_total` defaults to 1, so a property that has never been told how many
 * rooms it has behaves exactly as it did before: one booking fills it.
 */
@Injectable()
export class AvailabilityService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Inventory consumed per night across `[checkInDate, checkOutDate)`.
   *
   * Overlapping bookings rarely cover the same nights, so capacity has to be
   * evaluated date by date: A might hold Aug 1-5 and B Aug 3-7, and only Aug
   * 3-4 carries both. `generate_series` gives us one row per requested night
   * and the LEFT JOIN sums whatever overlaps it — nights with no bookings come
   * back as zeroes rather than going missing.
   */
  async getDailyUsage(
    propertyId: string,
    checkInDate: string,
    checkOutDate: string,
    opts: {
      excludeBookingId?: string | null;
      manager?: EntityManager;
      /**
       * Leave out dates held by the host's other calendars. Only the calendar
       * we publish TO those sites wants this: echoing their own bookings back
       * would make each platform block the other forever.
       */
      excludeLinkedCalendars?: boolean;
      /**
       * Leave out this traveler's own unpaid checkout holds. A traveler whose
       * payment failed must still see — and be able to rebook — the dates they
       * just tried for; booking again supersedes the old hold anyway.
       */
      excludeHoldsOfTravelerId?: string | null;
    } = {},
  ): Promise<DailyUsage[]> {
    const runner = opts.manager ?? this.dataSource;
    const linked = opts.excludeLinkedCalendars
      ? '0'
      : LINKED_CALENDAR_UNITS_SQL('$1::uuid', 'nights.day');

    const rows: UsageRow[] = await runner.query(
      `
      WITH nights AS (
        SELECT generate_series($2::date, $3::date - INTERVAL '1 day', INTERVAL '1 day')::date AS day
      )
      SELECT
        to_char(nights.day, 'YYYY-MM-DD')                          AS day,
        COALESCE(SUM(b.units_count), 0) + ${linked}                AS units,
        COALESCE(SUM(b.guest_count), 0)                            AS guests,
        COALESCE(SUM(b.horse_count + b.guest_horse_count), 0)      AS horses
      FROM nights
      LEFT JOIN bookings b
        ON b.property_id = $1
       AND b.check_in_date <= nights.day
       AND b.check_out_date > nights.day
       AND ($4::uuid IS NULL OR b.id <> $4::uuid)
       AND ${HOLDS_INVENTORY_SQL}
       AND NOT ($5::uuid IS NOT NULL AND b.status = 'pending'
                AND b.traveler_id = $5::uuid AND b.booking_group_id IS NULL)
      GROUP BY nights.day
      ORDER BY nights.day
      `,
      [
        propertyId,
        checkInDate,
        checkOutDate,
        opts.excludeBookingId ?? null,
        opts.excludeHoldsOfTravelerId ?? null,
      ],
    );

    return rows.map((r) => ({
      date: r.day,
      units: Number(r.units),
      guests: Number(r.guests),
      horses: Number(r.horses),
    }));
  }

  /**
   * Guests already booked into one specific day-experience slot (same date,
   * same `slot_start_time`) — the demand side of `checkSlotCapacity`.
   *
   * Keyed on `slot_start_time` rather than a date range: a slot is a single
   * night's worth of "day", so there is exactly one relevant date per
   * request, unlike the multi-night sum in `getDailyUsage`.
   */
  async getSlotUsage(
    propertyId: string,
    date: string,
    slotStartTime: string,
    opts: { excludeBookingId?: string | null; manager?: EntityManager } = {},
  ): Promise<number> {
    const runner = opts.manager ?? this.dataSource;

    const rows: { guests: string }[] = await runner.query(
      `
      SELECT COALESCE(SUM(b.guest_count), 0) AS guests
      FROM bookings b
      WHERE b.property_id = $1
        AND b.check_in_date = $2::date
        AND b.slot_start_time = $3
        AND ($4::uuid IS NULL OR b.id <> $4::uuid)
        AND ${HOLDS_INVENTORY_SQL}
      `,
      [propertyId, date, slotStartTime, opts.excludeBookingId ?? null],
    );
    return Number(rows[0]?.guests ?? 0);
  }

  /**
   * Can `requestedGuests` fit into this one slot on top of what's already
   * booked into it? A slot's `maxGuests` is a hard ceiling — full is full,
   * with no over-capacity/host-approval path (unlike the listing-level
   * `guests` gate in `checkCapacity`).
   */
  checkSlotCapacity(
    slot: ExperienceSlot,
    usedGuests: number,
    requestedGuests: number,
    date: string,
  ): CapacityResult {
    if (usedGuests + requestedGuests > slot.maxGuests) {
      const free = Math.max(0, slot.maxGuests - usedGuests);
      return {
        ok: false,
        gate: 'slot_guests',
        breach: 'availability',
        date,
        reason:
          free === 0
            ? `The ${slot.startTime}–${slot.endTime} slot on ${date} is full`
            : `Only room for ${free} more ${
                free === 1 ? 'guest' : 'guests'
              } in the ${slot.startTime}–${slot.endTime} slot on ${date} — you asked for ${requestedGuests}`,
      };
    }
    return { ok: true };
  }

  /**
   * Dates in `[fromDate, toDate)` the host has NOT opened for booking.
   *
   * This is the supply side of availability, independent of bookings: a date is
   * closed because of how the host configured the listing, not because someone
   * took it. `getDailyUsage` answers the demand side.
   *
   * The two are kept apart on purpose — folding host state into the unit sums
   * would make `syncCalendarForRange` self-referential, since it uses those
   * sums to decide which `is_auto_blocked` rows to write and clear.
   *
   * Host blackout dates (`is_blocked`) are NOT included here; they are reported
   * separately so the UI can distinguish "the host is closed" from "sold out".
   */
  async closedDates(
    property: OpenWindow,
    fromDate: string,
    toDate: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    const runner = manager ?? this.dataSource;

    // A day experience's scheduling model outranks `availability_type`. Keep
    // this block in step with the CASE at the top of `hostOpenSql`.
    const model = schedulingModelOf(property);
    if (model === SchedulingModel.requestToBook) return [];
    if (model === SchedulingModel.recurringAvailability) {
      const weekdays = recurringWeekdaysOf(property);
      if (weekdays.length === 0) return [];

      const rows: { day: string }[] = await runner.query(
        `
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day
        FROM generate_series($1::date, $2::date - INTERVAL '1 day', INTERVAL '1 day') AS d(day)
        WHERE EXTRACT(DOW FROM CAST(d.day AS date)) <> ALL($3::int[])
        ORDER BY d.day
        `,
        [fromDate, toDate, weekdays],
      );
      return rows.map((r) => r.day);
    }

    const mode =
      model === SchedulingModel.fixedSchedule
        ? OPT_IN_AVAILABILITY
        : property.availabilityType;
    const seasonal = (SEASONAL_AVAILABILITY as readonly string[]).includes(
      mode ?? '',
    );

    // always_available / always_except / unset: config closes nothing.
    if (!seasonal && mode !== OPT_IN_AVAILABILITY) return [];

    if (seasonal) {
      // A half-configured season closes nothing, matching hostOpenSql.
      if (!property.seasonStart || !property.seasonEnd) return [];

      if (property.seasonRecurring ?? true) {
        // Year ignored: compare MM-DD. A season whose start sorts AFTER its end
        // wraps the new year (Nov 1 → Feb 28), so its open set is two pieces.
        const rows: { day: string }[] = await runner.query(
          `
          WITH bounds AS (
            SELECT to_char($3::date, 'MM-DD') AS s, to_char($4::date, 'MM-DD') AS e
          )
          SELECT to_char(d.day, 'YYYY-MM-DD') AS day
          FROM generate_series($1::date, $2::date - INTERVAL '1 day', INTERVAL '1 day') AS d(day),
               bounds
          WHERE NOT (
            CASE
              WHEN bounds.s <= bounds.e
                THEN to_char(d.day, 'MM-DD') BETWEEN bounds.s AND bounds.e
              ELSE to_char(d.day, 'MM-DD') >= bounds.s
                OR to_char(d.day, 'MM-DD') <= bounds.e
            END
          )
          ORDER BY d.day
          `,
          [fromDate, toDate, property.seasonStart, property.seasonEnd],
        );
        return rows.map((r) => r.day);
      }

      const rows: { day: string }[] = await runner.query(
        `
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day
        FROM generate_series($1::date, $2::date - INTERVAL '1 day', INTERVAL '1 day') AS d(day)
        WHERE d.day < $3::date OR d.day > $4::date
        ORDER BY d.day
        `,
        [fromDate, toDate, property.seasonStart, property.seasonEnd],
      );
      return rows.map((r) => r.day);
    }

    // select_dates: closed unless the host explicitly opened the date.
    const rows: { day: string }[] = await runner.query(
      `
      SELECT to_char(night.day, 'YYYY-MM-DD') AS day
      FROM generate_series($2::date, $3::date - INTERVAL '1 day', INTERVAL '1 day') AS night(day)
      WHERE NOT EXISTS (
        SELECT 1 FROM property_calendars pc
        WHERE pc.property_id = $1
          AND pc.date = night.day
          AND pc.is_available = true
      )
      ORDER BY night.day
      `,
      [property.id, fromDate, toDate],
    );
    return rows.map((r) => r.day);
  }

  /**
   * Can `req` fit on top of what is already booked?
   *
   * Returns the first night that fails and which gate it failed, so the caller
   * can tell the traveler *why* rather than a flat "already booked".
   */
  async checkCapacity(
    capacity: PropertyCapacity,
    req: CapacityRequest,
    manager?: EntityManager,
  ): Promise<CapacityResult> {
    const units = Math.max(1, req.units);

    /*
     * Static ceilings first — they depend only on how big THIS booking is,
     * never on what else is booked, so they need no database read and they
     * give an honest message. A party over the host's maximum used to fall
     * through to the per-date guest gate below and be told "only room for 4
     * more guests", which reads as sold out even on an empty calendar.
     *
     * `staticBreaches` returns them in gate order, so `min_guests` still wins
     * over the rest exactly as it did before.
     */
    const [firstStatic] = AvailabilityService.staticBreaches(capacity, req);
    if (firstStatic) {
      return {
        ok: false,
        gate: firstStatic.gate,
        breach: 'static',
        date: req.checkInDate,
        reason: firstStatic.reason,
        limit: firstStatic.limit,
        requested: firstStatic.requested,
      };
    }

    const usage = await this.getDailyUsage(
      req.propertyId,
      req.checkInDate,
      req.checkOutDate,
      { excludeBookingId: req.excludeBookingId, manager },
    );

    /*
     * Past this point the request fits an empty listing, so every failure below
     * is genuinely "someone else took it" and `free` is an honest number.
     *
     * `free` clamps at zero rather than going negative, which it can now do:
     * an over-capacity booking approved by the host puts more guests on a date
     * than the listing's stated maximum, so `day.guests` legitimately exceeds
     * `guestCapacity`. Hence the zero cases below.
     */
    for (const day of usage) {
      if (day.units + units > capacity.unitsTotal) {
        const free = Math.max(0, capacity.unitsTotal - day.units);
        return {
          ok: false,
          gate: 'units',
          breach: 'availability',
          date: day.date,
          reason:
            free === 0
              ? `No units left on ${day.date}`
              : `Only ${free} of ${capacity.unitsTotal} units left on ${day.date} — you asked for ${units}`,
        };
      }

      if (
        capacity.guestCapacity !== null &&
        capacity.guestCapacity > 0 &&
        day.guests + req.guests > capacity.guestCapacity
      ) {
        const free = Math.max(0, capacity.guestCapacity - day.guests);
        return {
          ok: false,
          gate: 'guests',
          breach: 'availability',
          date: day.date,
          reason:
            free === 0
              ? `No guest space left on ${day.date}`
              : `Only room for ${free} more ${
                  free === 1 ? 'guest' : 'guests'
                } on ${day.date} — you asked for ${req.guests}`,
        };
      }

      if (
        capacity.numberOfHorses !== null &&
        capacity.numberOfHorses > 0 &&
        req.horses > 0 &&
        day.horses + req.horses > capacity.numberOfHorses
      ) {
        const free = Math.max(0, capacity.numberOfHorses - day.horses);
        return {
          ok: false,
          gate: 'horses',
          breach: 'availability',
          date: day.date,
          reason:
            free === 0
              ? `No stalls left on ${day.date}`
              : `Only ${free} ${
                  free === 1 ? 'stall' : 'stalls'
                } left on ${day.date} — you asked for ${req.horses}`,
        };
      }
    }

    return { ok: true };
  }

  /**
   * Units still free per night, for calendar sync.
   *
   * A date is only worth blocking once its LAST unit is gone — blocking on the
   * first booking is what made a 10-room property disappear from search after
   * one guest.
   */
  async remainingUnitsByDate(
    propertyId: string,
    unitsTotal: number,
    checkInDate: string,
    checkOutDate: string,
    manager?: EntityManager,
  ): Promise<Map<string, number>> {
    const usage = await this.getDailyUsage(
      propertyId,
      checkInDate,
      checkOutDate,
      { manager },
    );
    return new Map(
      usage.map((d) => [d.date, Math.max(0, unitsTotal - d.units)]),
    );
  }

  /** Reads the capacity gates off a property row. */
  static capacityOf(property: {
    unitsTotal?: number | null;
    guestCapacity?: number | null;
    minGuestCapacity?: number | null;
    guestsPerUnit?: number | null;
    numberOfHorses?: number | null;
  }): PropertyCapacity {
    return {
      unitsTotal: Math.max(1, property.unitsTotal ?? 1),
      // The coercion above is lossy on purpose — see `unitsDeclared`.
      unitsDeclared: (property.unitsTotal ?? 0) > 0,
      guestCapacity: property.guestCapacity ?? null,
      minGuestCapacity: property.minGuestCapacity ?? null,
      guestsPerUnit: property.guestsPerUnit ?? null,
      numberOfHorses: property.numberOfHorses ?? null,
    };
  }

  /**
   * Every static ceiling this request breaches on its own, before a single
   * other booking is counted. Pure — no database, no dates.
   *
   * Returns ALL of them rather than the first, because a party can be over on
   * guests and horses at once and a host deciding whether to make room has to
   * see both. The order matches the gate order in `checkCapacity` so the first
   * entry is the one a single-message caller should quote.
   */
  static staticBreaches(
    capacity: PropertyCapacity,
    req: Pick<CapacityRequest, 'units' | 'guests' | 'horses'>,
  ): StaticBreach[] {
    const units = Math.max(1, req.units);
    const out: StaticBreach[] = [];
    const plural = (n: number, noun: string) =>
      `${n} ${n === 1 ? noun : `${noun}s`}`;

    // Not convertible: a party too SMALL is not an overage, and there is
    // nothing for the host to make room for.
    if (
      capacity.minGuestCapacity !== null &&
      capacity.minGuestCapacity > 0 &&
      req.guests < capacity.minGuestCapacity
    ) {
      out.push({
        gate: 'min_guests',
        limit: capacity.minGuestCapacity,
        requested: req.guests,
        convertible: false,
        reason: `This listing takes a minimum of ${plural(
          capacity.minGuestCapacity,
          'guest',
        )} — you asked for ${req.guests}.`,
      });
    }

    // Not convertible: a derived ceiling, not one the host typed. The
    // traveler's own fix is to book more units, which they can do without
    // anyone's approval — so asking the host would be the wrong remedy.
    if (capacity.guestsPerUnit !== null && capacity.guestsPerUnit > 0) {
      const seats = capacity.guestsPerUnit * units;
      if (req.guests > seats) {
        out.push({
          gate: 'guests_per_unit',
          limit: seats,
          requested: req.guests,
          convertible: false,
          reason: `${req.guests} guests need more than ${plural(
            units,
            'unit',
          )} — this property allows ${capacity.guestsPerUnit} guests per unit.`,
        });
      }
    }

    if (units > capacity.unitsTotal) {
      out.push({
        gate: 'units',
        limit: capacity.unitsTotal,
        requested: units,
        // Only convertible when the host actually declared their inventory.
        convertible: capacity.unitsDeclared,
        reason: `This property has ${plural(
          capacity.unitsTotal,
          'unit',
        )} — you asked for ${units}.`,
      });
    }

    if (
      capacity.guestCapacity !== null &&
      capacity.guestCapacity > 0 &&
      req.guests > capacity.guestCapacity
    ) {
      out.push({
        gate: 'guests',
        limit: capacity.guestCapacity,
        requested: req.guests,
        convertible: true,
        reason: `This listing takes up to ${plural(
          capacity.guestCapacity,
          'guest',
        )} — you asked for ${req.guests}.`,
      });
    }

    if (
      capacity.numberOfHorses !== null &&
      capacity.numberOfHorses > 0 &&
      req.horses > capacity.numberOfHorses
    ) {
      out.push({
        gate: 'horses',
        limit: capacity.numberOfHorses,
        requested: req.horses,
        convertible: true,
        reason: `This listing has ${plural(
          capacity.numberOfHorses,
          'stall',
        )} — you asked for ${req.horses}.`,
      });
    }

    return out;
  }

  /**
   * The same stay, shrunk to the host's own maximums.
   *
   * Used for the residual check: re-running the gates on this answers "is the
   * overage the ONLY reason this doesn't fit?". If the clamped version still
   * fails, other bookings have taken the dates and no approval could rescue it.
   */
  static clampToCapacity(
    capacity: PropertyCapacity,
    req: CapacityRequest,
  ): CapacityRequest {
    const breaches = AvailabilityService.staticBreaches(capacity, req);
    const limitFor = (gate: CapacityGate) =>
      breaches.find((b) => b.gate === gate)?.limit;
    return {
      ...req,
      units: Math.min(req.units, limitFor('units') ?? req.units),
      guests: Math.min(req.guests, limitFor('guests') ?? req.guests),
      horses: Math.min(req.horses, limitFor('horses') ?? req.horses),
    };
  }

  /**
   * The capacity request an ALREADY CREATED booking should be re-checked with.
   *
   * A booking converted to a request is measured at the maximums frozen on its
   * own row, not at its full requested size. The overage is precisely what the
   * host is being asked to approve — re-litigating it at confirm time would
   * refund the payment for the one reason we deliberately allowed.
   *
   * The limits come from the booking's snapshot rather than the live property
   * so that a host lowering their maximum after checkout cannot blow up a cart
   * that is already paid for.
   */
  static recheckRequestFor(booking: {
    id: string;
    propertyId: string | null;
    checkInDate: string | null;
    checkOutDate: string | null;
    unitsCount?: number | null;
    guestCount?: number | null;
    horseCount?: number | null;
    guestHorseCount?: number | null;
    capacityOverage?: {
      breaches: { gate: string; limit: number; requested: number }[];
    } | null;
  }): CapacityRequest {
    const at = (gate: string, value: number) => {
      const frozen = booking.capacityOverage?.breaches.find(
        (b) => b.gate === gate,
      );
      return frozen ? Math.min(value, frozen.limit) : value;
    };
    return {
      propertyId: booking.propertyId!,
      checkInDate: booking.checkInDate!,
      checkOutDate: booking.checkOutDate!,
      units: at('units', booking.unitsCount ?? 1),
      guests: at('guests', booking.guestCount ?? 1),
      horses: at(
        'horses',
        (booking.horseCount ?? 0) + (booking.guestHorseCount ?? 0),
      ),
      excludeBookingId: booking.id,
    };
  }
}
