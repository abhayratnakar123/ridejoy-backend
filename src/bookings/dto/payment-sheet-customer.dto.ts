import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class PaymentSheetCustomerDto {
  @ApiProperty({
    example: 'pi_3Q1abcDEF',
    description: 'The unpaid PaymentIntent the Payment Sheet is about to show.',
  })
  @IsString()
  @Matches(/^pi_[A-Za-z0-9]+$/)
  paymentIntentId!: string;
}
