import { IsNumber, Max, Min } from 'class-validator';

/** A WGS84 point in a routing request body. */
export class LatLngDto {
  @IsNumber() @Min(-90) @Max(90) lat!: number;
  @IsNumber() @Min(-180) @Max(180) lng!: number;
}
