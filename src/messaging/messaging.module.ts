import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { Conversation } from './entities/conversation.entity';
import { Message } from './entities/message.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { User } from '../users/entities/user.entity';
import { CoHost } from '../modules/cohosts/entities/co-host.entity';
import { PushModule } from '../services/push/push.module';
import { TwilioModule } from '../services/twilio/twilio.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MessagingService } from './messaging.service';
import { MessagingRealtime } from './messaging.realtime';
import { MessagingGateway } from './messaging.gateway';
import {
  MessagesController,
  MessagingController,
} from './messaging.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Conversation,
      Message,
      Property,
      Booking,
      User,
      CoHost,
    ]),
    // The gateway verifies access tokens itself (sockets bypass the HTTP
    // passport strategy); the secret is passed per-call, so no options here.
    JwtModule.register({}),
    PushModule,
    TwilioModule,
    NotificationsModule,
  ],
  controllers: [MessagingController, MessagesController],
  providers: [MessagingService, MessagingRealtime, MessagingGateway],
  // MessagingRealtime is exported so AdminModule can kick a suspended user's
  // live sockets without depending on the gateway.
  exports: [MessagingService, MessagingRealtime],
})
export class MessagingModule {}
