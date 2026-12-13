import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';
import { PropertyMedia } from './property-media.entity';
import { PropertyCalendar } from './property-calendar.entity';
import { PropertyHorseProfile } from './property-horse-profile.entity';
import { Listing } from '../../../listings/entities/listing.entity';
import { BusinessHost } from '../../business-host/entities/business-host.entity';

export const PropertyType = {
  house: 'house',
  cabin: 'cabin',
  apartment: 'apartment',
  barn: 'barn',
  rv_spot: 'rv_spot',
  tent_site: 'tent_site',
  yurt: 'yurt',
  tiny_home: 'tiny_home',
  guest_house: 'guest_house',
  lodge: 'lodge',
  ranch: 'ranch',
  farm: 'farm',
} as const;
export type PropertyType = (typeof PropertyType)[keyof typeof PropertyType];

export const PrivacyType = {
  entire_place: 'entire_place',
  private_room: 'private_room',
  shared_room: 'shared_room',
} as const;
export type PrivacyType = (typeof PrivacyType)[keyof typeof PrivacyType];

export const ListingStatus = {
  draft: 'draft',
  active: 'active',
  inactive: 'inactive',
  suspended: 'suspended',
  pending_review: 'pending_review',
} as const;
export type ListingStatus = (typeof ListingStatus)[keyof typeof ListingStatus];

export const ListingCategory = {
  guest_listing: 'guest_listing',
  horse_accommodation: 'horse_accommodation',
  combined: 'combined',
  day_experience: 'day_experience',
  all_inclusive: 'all_inclusive',
} as const;
export type ListingCategory =
  (typeof ListingCategory)[keyof typeof ListingCategory];

export const ListingSubType = {
  entire_house: 'entire_house',
  private_cabin: 'private_cabin',
  rv_trailer: 'rv_trailer',
  dry_camping: 'dry_camping',
  single_day_experience: 'single_day_experience',
  multi_day_experience: 'multi_day_experience',
  horse_layover: 'horse_layover',
} as const;
export type ListingSubType =
  (typeof ListingSubType)[keyof typeof ListingSubType];

/**
 * True when a traveler may book this listing for a single date — check-in and
 * check-out on the same day, with no night in between.
 *
 * A host can reach a no-overnight listing down two different paths: the
 * `day_experience` category has its own wizard, and a `guest_listing` can be
 * marked `single_day_experience`. Both mean the same thing to a traveler, so
 * both open day-use. Everything else still needs a real night.
 *
 * Lives here, next to the enums, so bookings, the price quote and the
 * availability probe can't drift apart on what counts as a day experience.
 */
export function allowsDayUse(p: {
  listingCategory?: ListingCategory | null;
  listingSubType?: ListingSubType | null;
}): boolean {
  return (
    p.listingCategory === ListingCategory.day_experience ||
    p.listingSubType === ListingSubType.single_day_experience
  );
}

/**
 * True when this listing may be booked across MULTIPLE consecutive days as
 * one non-overnight experience (e.g. a 3-day clinic) — distinct from a single
 * day-use date, and distinct from an ordinary multi-night stay.
 *
 * Opt-in: the host must pick "Multi-day (non-overnight)" in the wizard
 * (`amenities.experienceDuration`), which only a listing that already
 * `allowsDayUse` even offers. Every other day-experience listing continues to
 * accept only a single date — a date-range request on one is rejected, not
 * silently billed as an overnight stay.
 */
export function allowsMultiDayExperience(p: {
  listingCategory?: ListingCategory | null;
  listingSubType?: ListingSubType | null;
  amenities?: unknown;
}): boolean {
  if (!allowsDayUse(p)) return false;
  const amenities = p.amenities;
  if (!amenities || typeof amenities !== 'object') return false;
  return (
    (amenities as Record<string, unknown>).experienceDuration ===
    'multi_day_non_overnight'
  );
}

/** Default cap on days-in-a-row a caller doesn't declare via the wizard. */
const DEFAULT_MAX_EXPERIENCE_DAYS = 7;

/**
 * The most consecutive days one booking may span on a multi-day experience.
 * Only meaningful when `allowsMultiDayExperience` is true; callers should
 * still call this unconditionally since the fallback is harmless otherwise.
 */
export function maxExperienceDaysOf(p: { amenities?: unknown }): number {
  const amenities = p.amenities;
  if (!amenities || typeof amenities !== 'object') {
    return DEFAULT_MAX_EXPERIENCE_DAYS;
  }
  const raw = (amenities as Record<string, unknown>).maxExperienceDays;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 2 ? n : DEFAULT_MAX_EXPERIENCE_DAYS;
}

export const PrivacyMode = {
  completely_private: 'completely_private',
  shared_with_host: 'shared_with_host',
  shared_with_other_guests: 'shared_with_other_guests',
  private_horse_spaces: 'private_horse_spaces',
  shared_with_host_on_site: 'shared_with_host_on_site',
  shared_with_other_travelers: 'shared_with_other_travelers',
} as const;
export type PrivacyMode = (typeof PrivacyMode)[keyof typeof PrivacyMode];

export const ParkingType = {
  pull_through: 'pull_through',
  back_in: 'back_in',
  both: 'both',
} as const;
export type ParkingType = (typeof ParkingType)[keyof typeof ParkingType];

export const AvailabilityType = {
  always_available: 'always_available',
  seasonally_available: 'seasonally_available',
  select_dates: 'select_dates',
  always_except: 'always_except',
  seasonally_except: 'seasonally_except',
} as const;
export type AvailabilityType =
  (typeof AvailabilityType)[keyof typeof AvailabilityType];

@Entity('properties')
@Index(['ownerId'])
@Index(['businessId'])
@Index(['status'])
@Index(['propertyType'])
@Index(['city', 'state'])
@Index(['basePrice'])
@Index(['deletedAt'])
export class Property {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'owner_id' })
  ownerId!: string;

  @Column({ type: 'uuid', name: 'business_id', nullable: true })
  businessId!: string | null;

  /**
   * The custom cancellation policy this listing is frozen to — either the
   * host's account default as it stood when the listing was created, or a
   * listing-specific override.
   *
   * It stays pointed at that exact version when the host approves a newer one:
   * approving only moves the host's own pointer. That is what makes listings
   * copy-at-creation rather than live-inheriting, and it is why a row whose
   * status has since become `superseded` must still resolve.
   *
   * Null means fall through to `cancellationPreset`, then to the legacy
   * `rules.cancellationPolicy`, then to the host's default.
   */
  @Column({ type: 'uuid', name: 'cancellation_policy_id', nullable: true })
  cancellationPolicyId!: string | null;

  /**
   * The RideJoy preset frozen onto this listing (`flexible` | `moderate` |
   * `strict`), when the policy in force is a preset rather than a ladder.
   *
   * A typed column rather than another key in the untyped `rules` blob
   * because `PropertiesService.update` replaces `rules` wholesale, so a PATCH
   * that omitted the key would silently drop the policy.
   */
  @Column({
    type: 'varchar',
    length: 16,
    name: 'cancellation_preset',
    nullable: true,
  })
  cancellationPreset!: string | null;

  /**
   * Lets travelers pay a non-refundable deposit now and the rest in monthly
   * payments: `{ enabled, depositCents, balanceDueDays, minTripCents }`.
   * Read through `normalizePlanSettings` (bookings/payment-plan.ts); null means
   * pay in full only.
   */
  @Column({ type: 'jsonb', name: 'payment_plan', nullable: true })
  paymentPlan!: Record<string, unknown> | null;

  /**
   * Whether the policy on this listing came from the host's account default
   * (`inherited`) or was set for this listing specifically (`override`).
   *
   * Load-bearing, not bookkeeping: a frozen inherited preset and a deliberate
   * per-listing preset override are the same string in `cancellationPreset`,
   * so this is the only thing that tells "apply to all my listings" which
   * listings it may move. It is also what the wizard reads to say "using your
   * profile policy" versus "overridden for this listing".
   */
  @Column({
    type: 'varchar',
    length: 16,
    name: 'cancellation_policy_source',
    default: 'inherited',
  })
  cancellationPolicySource!: 'inherited' | 'override';

  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'varchar', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', nullable: true })
  address!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_line2' })
  addressLine2!: string | null;

  @Column({ type: 'varchar', nullable: true })
  city!: string | null;

  @Column({ type: 'varchar', nullable: true })
  state!: string | null;

  @Column({ type: 'varchar', nullable: true })
  zipcode!: string | null;

  @Column({ type: 'varchar', nullable: true, default: 'US' })
  country!: string | null;

  @Column('double precision', { nullable: true })
  latitude!: number | null;

  @Column('double precision', { nullable: true })
  longitude!: number | null;

  @Column({
    type: 'enum',
    enum: [
      'house',
      'cabin',
      'apartment',
      'barn',
      'rv_spot',
      'tent_site',
      'yurt',
      'tiny_home',
      'guest_house',
      'lodge',
      'ranch',
      'farm',
    ],
    enumName: 'property_type_enum',
    nullable: true,
    name: 'property_type',
  })
  propertyType!: PropertyType | null;

  @Column({
    type: 'enum',
    enum: ['entire_place', 'private_room', 'shared_room'],
    enumName: 'privacy_type_enum',
    nullable: true,
    name: 'privacy_type',
  })
  privacyType!: PrivacyType | null;

  @Column({
    type: 'enum',
    enum: ['draft', 'active', 'inactive', 'suspended', 'pending_review'],
    enumName: 'listing_status_enum',
    default: 'draft',
  })
  status!: ListingStatus;

  @Column({ type: 'timestamp', nullable: true, name: 'published_at' })
  publishedAt!: Date | null;

  /**
   * When the host accepted the Release of Liability agreement while creating
   * this listing. Null = not accepted. Server-stamped from the
   * `acceptReleaseOfLiability` flag; never written from a client timestamp.
   */
  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'release_of_liability_accepted_at',
  })
  releaseOfLiabilityAcceptedAt!: Date | null;

  /**
   * Total guests the WHOLE property can take. Keeps its original meaning even
   * now that units are booked separately — if this were reinterpreted as
   * per-unit, every existing listing would silently multiply its capacity.
   */
  @Column({ type: 'integer', nullable: true, name: 'guest_capacity' })
  guestCapacity!: number | null;

  /**
   * Fewest guests required to book the WHOLE property. null → no minimum.
   * Same whole-property scope as `guestCapacity`, not per-unit.
   */
  @Column({ type: 'integer', nullable: true, name: 'min_guest_capacity' })
  minGuestCapacity!: number | null;

  /**
   * How many independently bookable rooms / cabins / stalls this property has.
   *
   * Defaults to 1, which reproduces the old all-or-nothing behaviour: one
   * booking fills the property. A host who sets this to 10 gets 10 concurrent
   * bookings for the same night, and `basePrice` is then the PER-UNIT nightly
   * rate rather than the whole-property rate.
   */
  @Column({ type: 'integer', default: 1, name: 'units_total' })
  unitsTotal!: number;

  /**
   * Cap on guests in a single unit. null → gate disabled (only the
   * whole-property `guestCapacity` applies). Stops 12 people booking one room
   * of a 20-guest lodge.
   */
  @Column({ type: 'integer', nullable: true, name: 'guests_per_unit' })
  guestsPerUnit!: number | null;

  @Column({ type: 'integer', nullable: true })
  bedrooms!: number | null;

  @Column({ type: 'integer', nullable: true })
  beds!: number | null;

  @Column('double precision', { nullable: true })
  bathrooms!: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  highlight!: string | null;

  @Column('double precision', { nullable: true, name: 'base_price' })
  basePrice!: number | null;

  @Column({ type: 'varchar', nullable: true, default: 'USD' })
  currency!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  amenities!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  pricing!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  rules!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  details!: unknown | null;

  @Column({ type: 'varchar', nullable: true, name: 'listing_category' })
  listingCategory!: ListingCategory | null;

  @Column({ type: 'varchar', nullable: true, name: 'listing_sub_type' })
  listingSubType!: ListingSubType | null;

  @Column({ type: 'varchar', nullable: true, name: 'privacy_mode' })
  privacyMode!: PrivacyMode | null;

  @Column({ type: 'varchar', nullable: true, name: 'parking_type' })
  parkingType!: ParkingType | null;

  @Column({ type: 'varchar', nullable: true, name: 'availability_type' })
  availabilityType!: AvailabilityType | null;

  @Column({ type: 'date', nullable: true, name: 'season_start' })
  seasonStart!: string | null;

  @Column({ type: 'date', nullable: true, name: 'season_end' })
  seasonEnd!: string | null;

  /**
   * True when the season repeats every year: only the month/day of
   * `seasonStart`/`seasonEnd` matter and the year is ignored. Defaults to true
   * because the host-facing copy for `seasonally_available` promises a range
   * "for each year"; false pins the season to the literal dates given.
   */
  @Column({ type: 'boolean', default: true, name: 'season_recurring' })
  seasonRecurring!: boolean;

  @Column({ type: 'integer', nullable: true, name: 'number_of_rigs' })
  numberOfRigs!: number | null;

  @Column({ type: 'integer', nullable: true, name: 'max_trailer_length' })
  maxTrailerLength!: number | null;

  @Column({ type: 'integer', nullable: true, name: 'number_of_horses' })
  numberOfHorses!: number | null;

  @Column({ type: 'integer', nullable: true, name: 'number_of_stalls' })
  numberOfStalls!: number | null;

  @Column({ type: 'integer', nullable: true, name: 'number_of_paddocks' })
  numberOfPaddocks!: number | null;

  @Column({ type: 'boolean', default: false, name: 'is_premium_experience' })
  isPremiumExperience!: boolean;

  @Column({ type: 'text', nullable: true, name: 'horse_space' })
  horseSpace!: string | null;

  /** What the listing offers, read by Claude (see smart-search/listing-traits). */
  @Column({ type: 'jsonb', nullable: true, name: 'ai_traits', select: false })
  aiTraits!: unknown | null;

  @Column({
    type: 'varchar',
    length: 40,
    nullable: true,
    name: 'ai_traits_hash',
    select: false,
  })
  aiTraitsHash!: string | null;

  @Column({
    type: 'timestamptz',
    nullable: true,
    name: 'ai_traits_at',
    select: false,
  })
  aiTraitsAt!: Date | null;

  @Column({ type: 'jsonb', nullable: true, name: 'checkin_instructions' })
  checkinInstructions!: unknown | null;

  @Column({ type: 'jsonb', nullable: true, name: 'checkout_instructions' })
  checkoutInstructions!: unknown | null;

  @Column({ type: 'integer', nullable: true, default: 1, name: 'current_step' })
  currentStep!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt!: Date | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id' })
  owner!: User;

  @ManyToOne(() => BusinessHost, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'business_id' })
  business!: BusinessHost | null;

  @OneToMany(() => PropertyMedia, (m) => m.property, { cascade: ['insert'] })
  media!: PropertyMedia[];

  @OneToMany(() => PropertyCalendar, (c) => c.property)
  calendar!: PropertyCalendar[];

  @OneToOne(() => PropertyHorseProfile, (h) => h.property, {
    cascade: ['insert', 'update'],
  })
  horseProfile!: PropertyHorseProfile;

  @OneToOne(() => Listing, (l) => l.property)
  listing!: Listing | null;
}
