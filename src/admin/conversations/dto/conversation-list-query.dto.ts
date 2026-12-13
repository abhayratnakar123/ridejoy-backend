import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class ConversationListQueryDto {
  /** Matches either party's name or email, or the listing title. */
  @IsOptional()
  @IsString()
  q?: string;

  /** Threads this person is in, on either side. */
  @IsOptional()
  @IsUUID()
  userId?: string;

  /** Threads about one listing (the listing the thread is currently about). */
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  /** The thread a booking was discussed in. */
  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @IsOptional()
  @IsIn(['active', 'archived', 'blocked'])
  status?: 'active' | 'archived' | 'blocked';

  /**
   * `host_unanswered`: the traveler sent the last message and the host has not
   * replied. The monitoring view for slow hosts and missed requests.
   */
  @IsOptional()
  @IsIn(['host_unanswered'])
  attention?: 'host_unanswered';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}

export class ConversationMessagesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number = 200;
}
