import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { Payout } from './entities/payout.entity';
import { User } from '../../users/entities/user.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { PayoutsService } from './payouts.service';
import { HostPayoutsController, StripeConnectWebhookController } from './payouts.controller';
import { StripeModule } from '../../services/stripe/stripe.module';
import { SettingsModule } from '../../settings/settings.module';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([Payout, User, Booking]),
    StripeModule,
    SettingsModule,
  ],
  controllers: [HostPayoutsController, StripeConnectWebhookController],
  providers: [PayoutsService],
  exports: [PayoutsService],
})
export class PayoutsModule {}
