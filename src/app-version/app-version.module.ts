import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppVersionController } from './app-version.controller';
import { StoreVersionsService } from './store-versions.service';
import { AppVersionService } from './app-version.service';
import { AppVersion } from './entities/app-version.entity';

@Module({
  imports: [TypeOrmModule.forFeature([AppVersion])],
  controllers: [AppVersionController],
  providers: [AppVersionService, StoreVersionsService],
  exports: [AppVersionService],
})
export class AppVersionModule {}
