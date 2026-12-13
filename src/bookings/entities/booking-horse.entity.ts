import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Booking } from './booking.entity';

/**
 * The saved horses a booking brings — one row per horse.
 *
 * `bookings.saved_horse_id` held a single uuid, so a traveler who selected two
 * horses had `horse_count: 2` stored against one identified horse and the host
 * only ever saw the first. That column stays, mirroring `ordinal = 0`, so
 * clients reading `savedHorseId` keep working; this table is the real list.
 *
 * A join table rather than a `uuid[]` column because per-horse booking facts
 * are coming (which stall it was given, whether it arrived), and those need
 * somewhere to live.
 *
 * `horse_id` has no foreign key: saved horses are elements of the untyped
 * `traveler_profiles.horses` jsonb array, not rows — see `utils/horse.util.ts`.
 * A horse deleted from the profile therefore leaves a row pointing at nothing,
 * which reads back as absent rather than as an error.
 */
@Entity('booking_horses')
@Index(['horseId'])
export class BookingHorse {
  @PrimaryColumn({ type: 'uuid', name: 'booking_id' })
  bookingId!: string;

  /** Id of an element of the owner's `traveler_profiles.horses` array. */
  @PrimaryColumn({ type: 'uuid', name: 'horse_id' })
  horseId!: string;

  /** Selection order, so the host sees the horses as the traveler listed them. */
  @Column({ type: 'integer', default: 0 })
  ordinal!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking!: Booking;
}
