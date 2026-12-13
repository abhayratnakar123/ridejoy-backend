import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmailModule } from '../services/email/email.module';
import { EarlyAccessSignup } from './entities/early-access-signup.entity';
import { EarlyAccessService } from './early-access.service';
import { EarlyAccessController } from './early-access.controller';

@Module({
  imports: [TypeOrmModule.forFeature([EarlyAccessSignup]), EmailModule],
  controllers: [EarlyAccessController],
  providers: [EarlyAccessService],
  exports: [TypeOrmModule],
})
export class EarlyAccessModule {}
