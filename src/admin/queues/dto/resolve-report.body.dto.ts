import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { REPORT_RESOLUTIONS } from '../../../reports/entities/report.entity';

export class ResolveReportBodyDto {
  @IsEnum(REPORT_RESOLUTIONS)
  resolution!: (typeof REPORT_RESOLUTIONS)[number];

  @IsString() @Length(1, 2000) admin_notes!: string;

  /**
   * Take the reported reel down as part of resolving. Implied by the
   * `content_removed` resolution; the separate flag exists so an admin can
   * suspend the author *and* pull the video in one action, which is the common
   * case for the worst reports.
   *
   * Ignored for reports that aren't about a reel.
   */
  @IsOptional() @IsBoolean() remove_content?: boolean;
}

export class DismissReportBodyDto {
  @IsString() @Length(1, 2000) admin_notes!: string;
}

export class RestoreContentBodyDto {
  @IsString() @Length(1, 2000) admin_notes!: string;
}
