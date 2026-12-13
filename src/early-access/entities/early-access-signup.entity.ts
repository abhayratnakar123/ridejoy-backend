import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const EarlyAccessIntent = {
  traveler: 'traveler',
  host: 'host',
  both: 'both',
} as const;
export type EarlyAccessIntent =
  (typeof EarlyAccessIntent)[keyof typeof EarlyAccessIntent];

@Entity('early_access_signups')
@Index(['intent', 'createdAt'])
export class EarlyAccessSignup {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({
    type: 'enum',
    enum: ['traveler', 'host', 'both'],
    enumName: 'early_access_intent_enum',
  })
  intent!: EarlyAccessIntent;

  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
