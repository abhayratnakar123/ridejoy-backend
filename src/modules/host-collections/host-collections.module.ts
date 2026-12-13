import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Property } from '../properties/entities/property.entity';
import { CoHost } from '../cohosts/entities/co-host.entity';
import { HostListingCollection } from './entities/host-listing-collection.entity';
import { HostListingCollectionItem } from './entities/host-listing-collection-item.entity';
import { HostCollectionsController } from './host-collections.controller';
import { HostCollectionsService } from './host-collections.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      HostListingCollection,
      HostListingCollectionItem,
      Property,
      CoHost,
    ]),
  ],
  controllers: [HostCollectionsController],
  providers: [HostCollectionsService],
  exports: [HostCollectionsService],
})
export class HostCollectionsModule {}
