import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';

/**
 * Admin review state of a host's uploaded insurance document. A listing can
 * only be published once this is `approved`.
 */
export const InsuranceVerificationStatus = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
} as const;
export type InsuranceVerificationStatus =
  (typeof InsuranceVerificationStatus)[keyof typeof InsuranceVerificationStatus];

@Entity('business_profiles')
@Index(['offersOvernightBoarding'])
@Index(['maxHorses'])
export class BusinessProfile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // FK to User (unique one-to-one)
  @Column({ type: 'uuid', unique: true, name: 'user_id' })
  userId!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  // Business address
  @Column({ type: 'varchar', nullable: true, name: 'business_name' })
  businessName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_street1' })
  businessStreet1!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_street2' })
  businessStreet2!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_city' })
  businessCity!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_state' })
  businessState!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_zipcode' })
  businessZipcode!: string | null;

  // Primary contact
  @Column({
    type: 'varchar',
    nullable: true,
    name: 'primary_contact_first_name',
  })
  primaryContactFirstName!: string | null;

  @Column({
    type: 'varchar',
    nullable: true,
    name: 'primary_contact_last_name',
  })
  primaryContactLastName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'primary_contact_phone' })
  primaryContactPhone!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'primary_contact_email' })
  primaryContactEmail!: string | null;

  // Service offerings (boolean, non-nullable, default false)
  @Column({
    type: 'boolean',
    default: false,
    name: 'offers_overnight_boarding',
  })
  offersOvernightBoarding!: boolean;

  @Column({ type: 'boolean', default: false, name: 'offers_human_lodging' })
  offersHumanLodging!: boolean;

  @Column({ type: 'boolean', default: false, name: 'offers_haul_in_spot' })
  offersHaulInSpot!: boolean;

  @Column({ type: 'boolean', default: false, name: 'offers_layover' })
  offersLayover!: boolean;

  @Column({ type: 'boolean', default: false, name: 'offers_guided_overnight' })
  offersGuidedOvernight!: boolean;

  @Column({ type: 'boolean', default: false, name: 'offers_guided_day_only' })
  offersGuidedDayOnly!: boolean;

  // Accommodation types
  @Column({ type: 'boolean', default: false, name: 'rv_hookups' })
  rvHookups!: boolean;

  @Column({ type: 'boolean', default: false, name: 'dry_rv_parking' })
  dryRvParking!: boolean;

  @Column({ type: 'boolean', default: false, name: 'boondocking' })
  boondocking!: boolean;

  @Column({ type: 'boolean', default: false, name: 'no_human_lodging' })
  noHumanLodging!: boolean;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'other_accommodations',
  })
  otherAccommodations!: string | null;

  // Amenities
  @Column({ type: 'boolean', default: false, name: 'feed_and_watering' })
  feedAndWatering!: boolean;

  @Column({ type: 'boolean', default: false, name: 'additional_bedding' })
  additionalBedding!: boolean;

  @Column({ type: 'boolean', default: false, name: 'shared_use_spaces' })
  sharedUseSpaces!: boolean;

  @Column({ type: 'boolean', default: false, name: 'security_systems' })
  securitySystems!: boolean;

  @Column({ type: 'boolean', default: false, name: 'riding_areas' })
  ridingAreas!: boolean;

  // Riding opportunities (String[] array)
  @Column('text', {
    array: true,
    default: () => "'{}'",
    name: 'riding_opportunities',
  })
  ridingOpportunities!: string[];

  // Insurance & media
  @Column({ type: 'boolean', nullable: true, name: 'has_own_insurance' })
  hasOwnInsurance!: boolean | null;

  @Column({ type: 'varchar', nullable: true, name: 'insurance_document_key' })
  insuranceDocumentKey!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'insurance_company' })
  insuranceCompany!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'insurance_policy_number' })
  insurancePolicyNumber!: string | null;

  // Insurance verification (admin-reviewed). A listing can only be published
  // once this is `approved`.
  @Column({
    type: 'enum',
    enum: ['pending', 'approved', 'rejected'],
    enumName: 'insurance_verification_status_enum',
    default: 'pending',
    name: 'insurance_verification_status',
  })
  insuranceVerificationStatus!: InsuranceVerificationStatus;

  @Column({ type: 'timestamp', nullable: true, name: 'insurance_verified_at' })
  insuranceVerifiedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'insurance_reviewed_by_admin_id' })
  insuranceReviewedByAdminId!: string | null;

  @Column({ type: 'text', nullable: true, name: 'insurance_rejection_reason' })
  insuranceRejectionReason!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'property_video_key' })
  propertyVideoKey!: string | null;

  // Capacity
  @Column({ type: 'int', nullable: true, name: 'max_guests' })
  maxGuests!: number | null;

  @Column({ type: 'int', nullable: true, name: 'max_horses' })
  maxHorses!: number | null;

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'max_trailer_size',
  })
  maxTrailerSize!: string | null;

  // Timestamps
  @Column({ type: 'timestamp', nullable: true, name: 'profile_submitted_at' })
  profileSubmittedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
