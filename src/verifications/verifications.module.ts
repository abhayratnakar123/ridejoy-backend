import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdVerification } from './entities/id-verification.entity';

@Module({
  imports: [TypeOrmModule.forFeature([IdVerification])],
  exports: [TypeOrmModule],
})
export class VerificationsModule {}
