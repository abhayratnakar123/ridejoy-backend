import { Global, Module } from '@nestjs/common';
import { AvailabilityService } from './availability.service';

/**
 * Capacity accounting shared by bookings (create + confirm + calendar sync) and
 * traveler-listings (search + the availability endpoint).
 *
 * Global because those two modules sit on opposite sides of the legacy/v1
 * folder split and importing one from the other would close a cycle. The
 * service only depends on `DataSource`, so there is nothing else to wire.
 */
@Global()
@Module({
  providers: [AvailabilityService],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
