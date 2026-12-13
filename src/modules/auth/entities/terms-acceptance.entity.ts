import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';

@Entity('terms_acceptances')
@Unique(['userId', 'documentType', 'documentVersion'])
@Index(['userId', 'documentType'])
export class TermsAcceptance {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'varchar', name: 'document_type' })
  documentType!: string;

  @Column({ type: 'varchar', name: 'document_version' })
  documentVersion!: string;

  @CreateDateColumn({ name: 'accepted_at' })
  acceptedAt!: Date;

  @Column({ type: 'varchar', nullable: true, name: 'ip_address' })
  ipAddress!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'user_agent' })
  userAgent!: string | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
