import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingGroupStatus } from '../entities/booking-group.entity';
import { BookingResponseDto } from './booking-response.dto';

export class BookingGroupResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() travelerId!: string;
  @ApiProperty() hostId!: string;
  @ApiProperty({ enum: BookingGroupStatus }) status!: BookingGroupStatus;

  @ApiProperty({ description: 'Amount charged for the whole cart, in cents' })
  totalCents!: number;

  @ApiProperty({ example: 'usd' }) currency!: string;

  @ApiPropertyOptional({
    description:
      'Stripe clientSecret for the ONE PaymentIntent covering every booking in the cart. Use it with the Payment Sheet. Only present while the cart is awaiting payment.',
  })
  stripeClientSecret!: string | null;

  @ApiPropertyOptional() stripePaymentIntentId!: string | null;

  @ApiPropertyOptional({
    description:
      'When the checkout hold on every listing in the cart expires (ISO). Drive the countdown from this.',
  })
  holdExpiresAt!: string | null;

  @ApiPropertyOptional() paymentMethod!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;

  @ApiProperty({
    type: [BookingResponseDto],
    description:
      'One booking per listing, in cart order. Each is an ordinary booking — after payment it can be viewed, cancelled or reviewed on its own.',
  })
  bookings!: BookingResponseDto[];
}
