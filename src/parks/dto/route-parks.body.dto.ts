import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { LatLngDto } from '../../routing/dto/lat-lng.dto';
import { RouteFiltersDto } from '../../routing/dto/route-filters.dto';

/**
 * Trip + filters. The park filters (`state`, `q`, `has_horse_camping`,
 * `has_horse_trails`, `min_rideable_miles`, `max_rideable_miles`) narrow the
 * parks; the listing filters are accepted so one body can go to both route
 * endpoints, but have no effect here.
 */
export class RouteParksBodyDto extends RouteFiltersDto {
  @ValidateNested() @Type(() => LatLngDto) from!: LatLngDto;
  @ValidateNested() @Type(() => LatLngDto) to!: LatLngDto;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LatLngDto)
  waypoints?: LatLngDto[];
  @IsOptional() @IsNumber() @Min(1) @Max(200) buffer_miles?: number = 50;
}
