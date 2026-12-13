import { Type } from 'class-transformer';
import { IsArray, IsDefined, IsNumber, IsOptional, Max, Min, ValidateNested } from 'class-validator';
import { LatLngDto } from '../../routing/dto/lat-lng.dto';
import { RouteFiltersDto } from '../../routing/dto/route-filters.dto';

/**
 * Trip + filters, the same body as `POST /parks/route` so a client can send
 * one request body to every route endpoint. Only `state` and `q` (name or
 * city) narrow fairgrounds; the other filters are accepted and ignored.
 */
export class RouteFairgroundsBodyDto extends RouteFiltersDto {
  @IsDefined() @ValidateNested() @Type(() => LatLngDto) from!: LatLngDto;
  @IsDefined() @ValidateNested() @Type(() => LatLngDto) to!: LatLngDto;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LatLngDto)
  waypoints?: LatLngDto[];
  @IsOptional() @IsNumber() @Min(1) @Max(200) buffer_miles?: number = 50;
}
