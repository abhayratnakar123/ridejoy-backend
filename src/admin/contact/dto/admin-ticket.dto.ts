import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketCategory,
  type TicketEventVisibility,
  type TicketPriority,
  type TicketStatus,
} from '../../../contact/contact-ticket.constants';

export class ListTicketsQueryDto {
  /** `active` (the default) = open + in progress + waiting on user; `all` = no filter. */
  @IsOptional()
  @IsIn(['active', 'all', ...TICKET_STATUSES])
  status?: 'active' | 'all' | TicketStatus;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;

  @IsOptional()
  @IsIn(TICKET_PRIORITIES)
  priority?: TicketPriority;

  @IsOptional()
  @IsIn(['me', 'unassigned'])
  assignee?: 'me' | 'unassigned';

  /** Ticket number, requester name, phone, email or subject. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AdminTicketReplyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  body!: string;

  /** `public` goes to the requester; `internal` is a note only admins see. */
  @IsIn(['public', 'internal'])
  visibility!: TicketEventVisibility;

  /** Optionally move the ticket in the same step, e.g. to `waiting_on_user`. */
  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: TicketStatus;
}

export class AdminTicketStatusDto {
  @IsIn(TICKET_STATUSES)
  status!: TicketStatus;

  /** Kept as an internal note alongside the change. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class AdminTicketAssignDto {
  /** `me` takes the ticket; `null` releases it back to the unassigned queue. */
  @ValidateIf((o: AdminTicketAssignDto) => o.assignee !== null)
  @IsIn(['me'])
  assignee!: 'me' | null;
}

export class AdminTicketUpdateDto {
  @IsOptional()
  @IsIn(TICKET_PRIORITIES)
  priority?: TicketPriority;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;
}
