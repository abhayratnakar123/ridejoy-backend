import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { UserRole } from './user-role.entity';
import { TravelerProfile } from '../../modules/traveler-profile/entities/traveler-profile.entity';

export const CheckrStatus = {
  pending: 'pending',
  clear: 'clear',
  consider: 'consider',
  suspended: 'suspended',
} as const;
export type CheckrStatus = (typeof CheckrStatus)[keyof typeof CheckrStatus];

export const HostType = {
  individual: 'individual',
  business: 'business',
  non_profit: 'non_profit',
  traveler: 'traveler',
} as const;
export type HostType = (typeof HostType)[keyof typeof HostType];

export const StripeConnectStatus = {
  not_started: 'not_started',
  pending: 'pending',
  enabled: 'enabled',
  disabled: 'disabled',
  restricted: 'restricted',
} as const;
export type StripeConnectStatus =
  (typeof StripeConnectStatus)[keyof typeof StripeConnectStatus];

@Entity('users')
@Index(['email'])
@Index(['phone'])
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // Identity
  @Column({ type: 'varchar', nullable: true, unique: true })
  email!: string | null;

  @Column({ type: 'varchar', nullable: true, unique: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 255, name: 'password_hash' })
  @Exclude()
  passwordHash!: string;

  // Shareable referral code, unique per user. Nullable: the public signup flow
  // doesn't assign one yet (frontend not ready), so new users may have none
  // until the referral flow ships or an admin assigns one. Postgres allows many
  // NULLs under the unique index.
  @Column({
    type: 'varchar',
    length: 16,
    unique: true,
    nullable: true,
    name: 'referral_code',
  })
  referralCode!: string | null;

  // Set when an admin deliberately makes this user a referrer (the spreadsheet
  // import). Having a `referral_code` does NOT mean someone is an ambassador —
  // AddReferrals1783400000000 backfilled a code onto every user that existed at
  // the time, so the code column can't be used to tell the two apart.
  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'referral_partner_since',
  })
  referralPartnerSince!: Date | null;

  // Profile
  @Column({ type: 'varchar', nullable: true, name: 'first_name' })
  firstName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'last_name' })
  lastName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'profile_photo_url' })
  profilePhotoUrl!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'location_city' })
  locationCity!: string | null;

  @Column({
    type: 'varchar',
    length: 2,
    nullable: true,
    name: 'location_state',
  })
  locationState!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'date_of_birth' })
  dateOfBirth!: Date | null;

  // Verification flags
  @Column({ type: 'boolean', default: false, name: 'email_verified' })
  emailVerified!: boolean;

  @Column({ type: 'boolean', default: false, name: 'phone_verified' })
  phoneVerified!: boolean;

  @Column({ type: 'boolean', default: false, name: 'id_verified' })
  idVerified!: boolean;

  @Column({ type: 'varchar', nullable: true, name: 'id_document_url' })
  idDocumentUrl!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'id_verified_at' })
  idVerifiedAt!: Date | null;

  // Checkr
  @Column({
    type: 'varchar',
    length: 64,
    nullable: true,
    name: 'checkr_report_id',
  })
  checkrReportId!: string | null;

  @Column({
    type: 'enum',
    enum: ['pending', 'clear', 'consider', 'suspended'],
    enumName: 'checkr_status_enum',
    nullable: true,
    name: 'checkr_status',
  })
  checkrStatus!: CheckrStatus | null;

  // Stripe
  @Column({
    type: 'varchar',
    nullable: true,
    name: 'stripe_connect_account_id',
  })
  @Exclude()
  stripeConnectAccountId!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'stripe_customer_id' })
  @Exclude()
  stripeCustomerId!: string | null;

  // Emergency contact
  @Column({ type: 'varchar', nullable: true, name: 'emergency_contact_name' })
  emergencyContactName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'emergency_contact_phone' })
  emergencyContactPhone!: string | null;

  // Bio
  @Column({ type: 'varchar', length: 500, nullable: true })
  about!: string | null;

  @Column({
    type: 'enum',
    enum: ['individual', 'business', 'non_profit', 'traveler'],
    enumName: 'host_type_enum',
    nullable: true,
    name: 'host_type',
  })
  hostType!: HostType | null;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'host_headline',
  })
  hostHeadline!: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true, name: 'host_about' })
  hostAbout!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'host_since' })
  hostSince!: Date | null;

  /**
   * "Available to message today" switch shown on the host profile and in chat.
   * Dated on purpose: the flag lapses once its day passes, so a host who
   * switches off for an afternoon is back on tomorrow without remembering to.
   * Resolve it with isAvailableToMessage() — never read the columns raw.
   */
  @Column({ type: 'boolean', default: true, name: 'messaging_available' })
  messagingAvailable!: boolean;

  /** The day `messagingAvailable` was set for (`YYYY-MM-DD`), null when never set. */
  @Column({ type: 'date', nullable: true, name: 'messaging_availability_date' })
  messagingAvailabilityDate!: string | null;

  /**
   * The host's account-wide cancellation policy, inherited by every listing
   * they create. Two columns because the default can be either a RideJoy
   * preset or an approved custom ladder, and the preset stays as the fallback
   * while a custom one is pending or after it is rejected.
   *
   * Never read these raw — resolve through `resolveEffectivePolicy()` in
   * `bookings/cancellation-policy.ts`, which walks the full chain from the
   * booking's own snapshot down to here.
   */
  @Column({
    type: 'varchar',
    length: 16,
    default: 'flexible',
    name: 'default_cancellation_preset',
  })
  defaultCancellationPreset!: string;

  /** The approved custom default, or null when the preset above applies. */
  @Column({
    type: 'uuid',
    nullable: true,
    name: 'default_cancellation_policy_id',
  })
  defaultCancellationPolicyId!: string | null;

  /** Travel journal colors the rider picked: 1–3 hex colors. */
  @Column({ type: 'jsonb', nullable: true, name: 'journal_theme' })
  journalTheme!: { colors: string[] } | null;

  @Column({ type: 'timestamp', nullable: true, name: 'traveler_since' })
  travelerSince!: Date | null;

  // Host profile (extended)
  @Column({ type: 'varchar', nullable: true, name: 'preferred_name' })
  preferredName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_street1' })
  addressStreet1!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_street2' })
  addressStreet2!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_city' })
  addressCity!: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'address_state',
  })
  addressState!: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    nullable: true,
    name: 'address_zipcode',
  })
  addressZipcode!: string | null;

  @Column({
    type: 'double precision',
    nullable: true,
    name: 'address_latitude',
  })
  addressLatitude!: number | null;

  @Column({
    type: 'double precision',
    nullable: true,
    name: 'address_longitude',
  })
  addressLongitude!: number | null;

  @Column({ type: 'varchar', nullable: true, name: 'id_document_front_key' })
  idDocumentFrontKey!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'id_document_back_key' })
  idDocumentBackKey!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'id_document_front_url' })
  idDocumentFrontUrl!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'id_document_back_url' })
  idDocumentBackUrl!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'id_number' })
  idNumber!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'id_type' })
  idType!: string | null;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'id_documents_uploaded_at',
  })
  idDocumentsUploadedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'terms_accepted_at' })
  termsAcceptedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true, name: 'terms_version' })
  termsVersion!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'privacy_accepted_at' })
  privacyAcceptedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true, name: 'privacy_version' })
  privacyVersion!: string | null;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'background_check_consented_at',
  })
  backgroundCheckConsentedAt!: Date | null;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'host_profile_completed_at',
  })
  hostProfileCompletedAt!: Date | null;

  // Stripe Connect status
  @Column({
    type: 'enum',
    enum: ['not_started', 'pending', 'enabled', 'disabled', 'restricted'],
    enumName: 'stripe_connect_status_enum',
    default: 'not_started',
    name: 'stripe_connect_status',
  })
  stripeConnectStatus!: StripeConnectStatus;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'stripe_connect_completed_at',
  })
  stripeConnectCompletedAt!: Date | null;

  // Suspension
  @Column({ type: 'boolean', default: false })
  suspended!: boolean;

  @Column({ type: 'varchar', nullable: true, name: 'suspended_reason' })
  suspendedReason!: string | null;

  /** Permanently deleted: the row is an empty shell kept so shared records
   *  (bookings, reviews, conversations) still resolve. See AccountErasureService. */
  @Column({ type: 'timestamp', nullable: true, name: 'erased_at' })
  erasedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt!: Date | null;

  @OneToMany(() => UserRole, (ur) => ur.user, { cascade: ['insert'] })
  userRoles!: UserRole[];

  @OneToOne(() => TravelerProfile, (tp) => tp.user)
  travelerProfile?: TravelerProfile;
}
