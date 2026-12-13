import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  TICKET_CATEGORIES,
  type TicketCategory,
} from '../contact-ticket.constants';

export class CreateContactQueryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  @Matches(/^\+?[\d\s\-().]{7,30}$/, { message: 'Invalid phone number' })
  phoneNumber!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  subject!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  message!: string;

  @ApiPropertyOptional({
    enum: TICKET_CATEGORIES,
    default: 'general',
    description:
      'Omit when the form has no category picker; support can set it later.',
  })
  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;
}
