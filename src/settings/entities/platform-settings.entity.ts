import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * The single (singleton) row id. The table is constrained to exactly one row
 * (`CHECK (id = 1)` in the migration) so platform-wide settings live in one
 * predictable place.
 */
export const PLATFORM_SETTINGS_ID = 1;

/**
 * Numeric columns come back from pg as strings; this transformer keeps the
 * entity field a real `number` in JS.
 */
const decimalToNumber = {
  to: (value?: number | null) => value,
  from: (value?: string | null) => (value == null ? value : parseFloat(value)),
};

/**
 * Platform-wide settings, editable at runtime by an admin. Currently holds the
 * two marketplace fees. Singleton: always exactly one row (`id = 1`).
 */
@Entity('platform_settings')
export class PlatformSettings {
  @PrimaryColumn({ type: 'int', default: PLATFORM_SETTINGS_ID })
  id!: number;

  /**
   * Fee charged to the traveler on top of the base nightly amount, as a
   * percentage of the base (e.g. `10` = 10%). Shown in the price quote.
   */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'traveler_service_fee_percent',
    default: 10,
    transformer: decimalToNumber,
  })
  travelerServiceFeePercent!: number;

  /**
   * Fee the platform keeps from the host's earnings, as a percentage of the
   * booking base amount (e.g. `3` = 3%). Deducted from the host's payout
   * balance. `0` means the host keeps the full base amount.
   */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'host_service_fee_percent',
    default: 0,
    transformer: decimalToNumber,
  })
  hostServiceFeePercent!: number;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
