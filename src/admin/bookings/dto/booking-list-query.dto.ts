import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  BOOKING_ATTENTION_KINDS,
  type BookingAttentionFilter,
} from '../booking-attention';

export class BookingListQueryDto {
  @IsOptional()
  @IsArray()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : value,
  )
  status?: string[];

  @IsOptional()
  @IsString()
  q?: string;

  /** Everything this person was party to, either side of the booking.
   *  The user profile computes "bookings as host" and had nowhere to send it:
   *  `q` only ever matched the traveler's email. */
  @IsOptional()
  @IsUUID()
  userId?: string;

  /** Narrows `userId` to one side of the booking. Without it, either side. */
  @IsOptional()
  @IsIn(['host', 'traveler'])
  side?: 'host' | 'traveler';

  /** Bookings that need a human: the same definition the dashboard counts. */
  @IsOptional()
  @IsIn(['any', ...BOOKING_ATTENTION_KINDS])
  attention?: BookingAttentionFilter;

  /** Instant bookings or request-to-book ones — the console's Requests tab. */
  @IsOptional()
  @IsIn(['instant', 'request'])
  bookingType?: 'instant' | 'request';

  /** Bookings of one property: what a listing's booking count counts. */
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}
