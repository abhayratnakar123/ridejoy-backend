import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export const PayoutStatus = {
  pending: 'pending',
  paid: 'paid',
  failed: 'failed',
} as const;
export type PayoutStatus = (typeof PayoutStatus)[keyof typeof PayoutStatus];

@Entity('payouts')
@Index(['hostId'])
@Index(['status'])
export class Payout {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ type: 'uuid', name: 'host_id' })
  hostId!: string;

  @Column({ type: 'int', name: 'amount_cents' })
  amountCents!: number;

  @Column({ type: 'varchar', length: 8, default: 'usd' })
  currency!: string;

  @Column({
    type: 'enum',
    enum: ['pending', 'paid', 'failed'],
    enumName: 'payout_status_enum',
    default: 'pending',
  })
  status!: PayoutStatus;

  @Column({ type: 'varchar', nullable: true, name: 'stripe_transfer_id' })
  stripeTransferId!: string | null;

  @Column({ type: 'text', nullable: true, name: 'failure_reason' })
  failureReason!: string | null;

  @CreateDateColumn({ name: 'requested_at' })
  requestedAt!: Date;

  @Column({ type: 'timestamp', nullable: true, name: 'processed_at' })
  processedAt!: Date | null;
}
