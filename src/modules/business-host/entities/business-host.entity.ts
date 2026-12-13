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

@Entity('business_hosts')
@Index(['userId'])
export class BusinessHost {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // One-to-one with User
  @Column({ type: 'uuid', unique: true, name: 'user_id' })
  userId!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  // Business identity
  @Column({ type: 'varchar', name: 'business_name', nullable: true })
  businessName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_phone' })
  businessPhone!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_email' })
  businessEmail!: string | null;

  // Business address
  @Column({ type: 'varchar', nullable: true, name: 'business_address_street1' })
  businessAddressStreet1!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_address_street2' })
  businessAddressStreet2!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_address_city' })
  businessAddressCity!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_address_state' })
  businessAddressState!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'business_address_zipcode' })
  businessAddressZipcode!: string | null;

  @Column({ type: 'double precision', nullable: true, name: 'business_address_latitude' })
  businessAddressLatitude!: number | null;

  @Column({ type: 'double precision', nullable: true, name: 'business_address_longitude' })
  businessAddressLongitude!: number | null;

  // Additional contact info (optional)
  @Column({ type: 'varchar', nullable: true, name: 'additional_contact_name' })
  additionalContactName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'additional_contact_title' })
  additionalContactTitle!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'additional_contact_email' })
  additionalContactEmail!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'additional_contact_phone' })
  additionalContactPhone!: string | null;

  // Representative
  @Column({ type: 'varchar', nullable: true, name: 'representative_name' })
  representativeName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'representative_title' })
  representativeTitle!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'representative_email' })
  representativeEmail!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'representative_phone' })
  representativePhone!: string | null;

  // Business license
  @Column({ type: 'varchar', nullable: true, name: 'business_license_number' })
  businessLicenseNumber!: string | null;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'business_license_expiry',
  })
  businessLicenseExpiry!: Date | null;

  // Business documents
  @Column({ type: 'varchar', nullable: true, name: 'business_document_key' })
  businessDocumentKey!: string | null;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'business_document_uploaded_at',
  })
  businessDocumentUploadedAt!: Date | null;

  // Legal acceptance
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
    name: 'host_agreement_accepted_at',
  })
  hostAgreementAcceptedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true, name: 'host_agreement_version' })
  hostAgreementVersion!: string | null;

  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'business_profile_completed_at',
  })
  businessProfileCompletedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
