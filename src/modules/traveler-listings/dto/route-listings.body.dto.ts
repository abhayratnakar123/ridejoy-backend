import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { LatLngDto } from '../../../routing/dto/lat-lng.dto';
import { RouteFiltersDto } from '../../../routing/dto/route-filters.dto';

/**
 * Same trip shape as `RouteParksBodyDto`, so a client can send one body to both
 * route endpoints. Only the default buffer differs: travelers will detour
 * further for a national park than for somewhere to sleep.
 *
 * The listing filters (`city`, `checkIn`/`checkOut`, `priceMin`/`priceMax`,
 * `amenities`, `guests`, `horses`, `privacyType`, `propertyType`,
 * `listingCategory`, `minBedrooms`, `minBeds`, `minBathrooms`, `minRating`,
 * `petsAllowed`) plus `state` narrow the listings; the park filters are
 * accepted but have no effect here.
 */
export class RouteListingsBodyDto extends RouteFiltersDto {
  @ValidateNested() @Type(() => LatLngDto) from!: LatLngDto;
  @ValidateNested() @Type(() => LatLngDto) to!: LatLngDto;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LatLngDto)
  waypoints?: LatLngDto[];
  @IsOptional() @IsNumber() @Min(1) @Max(200) buffer_miles?: number = 25;
}
