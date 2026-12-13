import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeferredLink } from './deferred-link.entity';
import { DeferredLinksController } from './deferred-links.controller';
import { DeferredLinksService } from './deferred-links.service';

@Module({
  imports: [TypeOrmModule.forFeature([DeferredLink])],
  controllers: [DeferredLinksController],
  providers: [DeferredLinksService],
})
export class DeferredLinksModule {}
