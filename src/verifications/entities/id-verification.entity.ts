import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type IdVerificationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 're_uploaded';

@Entity('id_verifications')
@Index(['status', 'uploadedAt'])
@Index(['userId'])
export class IdVerification {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'user_id' }) userId!: string;
  @Column({ type: 'text', name: 'image_url' }) imageUrl!: string;
  @Column({ type: 'varchar', length: 256, nullable: true, name: 'ocr_name' })
  ocrName!: string | null;
  @Column({
    type: 'enum',
    enum: ['pending', 'approved', 'rejected', 're_uploaded'],
    enumName: 'id_verifications_status_enum',
    default: 'pending',
  })
  status!: IdVerificationStatus;
  @Column({ type: 'timestamp', default: () => 'now()', name: 'uploaded_at' })
  uploadedAt!: Date;
  @Column({ type: 'timestamp', nullable: true, name: 'reviewed_at' })
  reviewedAt!: Date | null;
  @Column({ type: 'uuid', nullable: true, name: 'reviewed_by_admin_id' })
  reviewedByAdminId!: string | null;
  @Column({ type: 'text', nullable: true, name: 'rejection_reason' })
  rejectionReason!: string | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
