import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * The secret in a listing's RideJoy calendar link. Anyone with the link can see
 * which dates are taken (never who booked), so a host can replace it.
 */
@Entity('calendar_export_tokens')
export class CalendarExportToken {
  @PrimaryColumn({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  token!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
