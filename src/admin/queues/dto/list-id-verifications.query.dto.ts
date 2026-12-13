import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class ListIdVerificationsQueryDto {
  @IsOptional()
  @IsArray()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : value,
  )
  status?: string[];

  /** Free-text search across the user's email, first name, and last name. */
  @IsOptional() @IsString() q?: string;

  /** Every submission by this user, so a reviewer can see that an ID was
   *  rejected before rather than judging a re-upload as a first attempt. */
  @IsOptional() @IsUUID() userId?: string;

  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number =
    50;
}
