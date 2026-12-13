import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  BookingShippingAddressDto,
  CreateBookingDto,
} from './create-booking.dto';

/**
 * One listing in a cart. Identical to a single booking request — same fields,
 * same validators — minus what is shared by the whole cart (currency and the
 * Stripe shipping address, which belong to the one PaymentIntent).
 */
export class CreateBookingItemDto extends OmitType(CreateBookingDto, [
  'currency',
  'shippingAddress',
] as const) {}

export class CreateBookingCheckoutDto {
  @ApiProperty({
    type: [CreateBookingItemDto],
    description:
      'The listings in the cart, 2–10 of them. Every listing must belong to the same host and appear only once (use `unitsCount` to book more than one unit of a listing). Each item carries its own dates, guests, horses, bookingType and price_breakdown.',
  })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CreateBookingItemDto)
  items!: CreateBookingItemDto[];

  @ApiProperty({
    example: 'USD',
    description: 'Currency code for the whole cart',
  })
  @IsString()
  currency!: string;

  @ApiPropertyOptional({
    type: BookingShippingAddressDto,
    description:
      "Address to attach to the PaymentIntent so Affirm is offered. Optional: falls back to the traveler's stored profile address. Never blocks the payment.",
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => BookingShippingAddressDto)
  shippingAddress?: BookingShippingAddressDto;
}
