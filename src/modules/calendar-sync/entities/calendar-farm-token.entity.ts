import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** The secret in a host's farm-wide calendar link: every RideJoy booking, all listings. */
@Entity('calendar_farm_tokens')
export class CalendarFarmToken {
  @PrimaryColumn({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  token!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
