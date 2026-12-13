import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { ContactQuery } from './entities/contact-query.entity';
import { ContactQueryEvent } from './entities/contact-query-event.entity';
import { EmailModule } from '../services/email/email.module';
import { ContactService } from './contact.service';
import { ContactController } from './contact.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([ContactQuery, ContactQueryEvent, User]),
    EmailModule,
  ],
  controllers: [ContactController],
  providers: [ContactService],
  exports: [TypeOrmModule],
})
export class ContactModule {}
