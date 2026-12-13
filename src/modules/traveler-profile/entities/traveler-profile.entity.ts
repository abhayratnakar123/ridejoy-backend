import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';

@Entity('traveler_profiles')
@Index(['userId'], { unique: true })
export class TravelerProfile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @OneToOne(() => User, (user) => user.travelerProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  // ── Basic profile (set via traveler-profile/submit) ──────────────
  @Column({ type: 'varchar', nullable: true, name: 'preferred_name' })
  preferredName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_street1' })
  addressStreet1!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_street2' })
  addressStreet2!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_city' })
  addressCity!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_state' })
  addressState!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'address_zipcode' })
  addressZipcode!: string | null;

  // Emergency contacts stored as JSONB array: [{ name, relationship, phone }]
  @Column({ type: 'jsonb', nullable: true, name: 'emergency_contacts' })
  emergencyContacts!: Array<{ name: string; relationship: string; phone: string }> | null;

  // ── Agreements (set via traveler-profile/submit) ──────────────────
  @Column({ type: 'timestamp', nullable: true, name: 'terms_accepted_at' })
  termsAcceptedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true, name: 'terms_version' })
  termsVersion!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'privacy_accepted_at' })
  privacyAcceptedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true, name: 'privacy_version' })
  privacyVersion!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'background_check_consented_at' })
  backgroundCheckConsentedAt!: Date | null;

  // ── Identity preferences (set via form, step 1) ──────────────────
  @Column({ type: 'varchar', nullable: true })
  gender!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'pronoun_preference' })
  pronounPreference!: string | null;

  @Column({ type: 'text', nullable: true, name: 'community_preference' })
  communityPreference!: string | null;

  // ── Accessibility needs (set via form, step 2) ────────────────────
  // { sensory: string[], mobility: string[], health_energy: string[], care_comfort: string[], health_disclosure: string }
  @Column({ type: 'jsonb', nullable: true, name: 'accessibility_needs' })
  accessibilityNeeds!: Record<string, any> | null;

  // ── Professional rider (set via form, step 3) ─────────────────────
  @Column({ type: 'boolean', nullable: true, name: 'is_professional_rider' })
  isProfessionalRider!: boolean | null;

  // { credentialUrl, competitionRecordUrl, businessLicenseUrl, references: [{name, phone}], authorizesContact }
  @Column({ type: 'jsonb', nullable: true, name: 'professional_credentials' })
  professionalCredentials!: Record<string, any> | null;

  // ── Disciplines (set via form, step 4) ───────────────────────────
  @Column({ type: 'text', array: true, nullable: true, name: 'riding_vibe' })
  ridingVibe!: string[] | null;

  @Column({ type: 'text', array: true, nullable: true, name: 'riding_styles' })
  ridingStyles!: string[] | null;

  @Column({ type: 'text', array: true, nullable: true, name: 'terrain_interests' })
  terrainInterests!: string[] | null;

  @Column({ type: 'text', array: true, nullable: true, name: 'unmounted_activities' })
  unmountedActivities!: string[] | null;

  @Column({ type: 'varchar', nullable: true, name: 'usage_pattern' })
  usagePattern!: string | null;

  // ── Travel style (set via form, step 5) ─────────────────────────
  @Column({ type: 'text', array: true, nullable: true, name: 'travel_styles' })
  travelStyles!: string[] | null;

  @Column({ type: 'varchar', nullable: true, name: 'travels_with_horses' })
  travelsWithHorses!: string | null;

  // ── Horses & trailer (set via form, step 6) ─────────────────────
  // [{ breed, gender, size, birthday, photoUrl }]
  @Column({ type: 'jsonb', nullable: true })
  horses!: Array<Record<string, any>> | null;

  @Column({ type: 'varchar', nullable: true, name: 'trailer_size' })
  trailerSize!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'truck_trailer_length' })
  truckTrailerLength!: string | null;

  @Column({ type: 'text', array: true, nullable: true, name: 'hookup_needs' })
  hookupNeeds!: string[] | null;

  // ── Status ───────────────────────────────────────────────────────
  @Column({ type: 'timestamp', nullable: true, name: 'profile_submitted_at' })
  profileSubmittedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'form_completed_at' })
  formCompletedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
