import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

/** What the report is about, derived from which id column is populated. */
export const REPORT_TARGETS = ['reel', 'message', 'user'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export class ListReportsQueryDto {
  /** Lets the admin panel run a reel-moderation queue separate from the chat
   *  and conduct queues without a second endpoint. */
  @IsOptional() @IsIn(REPORT_TARGETS) target?: ReportTarget;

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

  /** Every report this person is party to, as reporter or reported. Both
   *  columns are already indexed on the entity; only the filter was missing. */
  @IsOptional() @IsUUID() userId?: string;

  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number =
    50;
}
