import { PartialType } from '@nestjs/swagger';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsBoolean,
  IsArray,
  IsNumber,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SubmitTravelerProfileDto } from './submit-traveler-profile.dto';

class HorseDto {
  @IsOptional() @IsString() breed?: string;
  @IsOptional() @IsString() gender?: string;
  @IsOptional() @IsString() size?: string;
  @IsOptional() @IsString() birthday?: string;
  @IsOptional() @IsString() photoUrl?: string;
}

export class UpdateTravelerProfileDto extends PartialType(SubmitTravelerProfileDto) {
  // ── Identity preferences (form step 1) ───────────────────────────
  @ApiPropertyOptional() @IsOptional() @IsString() gender?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pronounPreference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() communityPreference?: string;

  // ── Accessibility needs (form step 2) ────────────────────────────
  @ApiPropertyOptional() @IsOptional() accessibilityNeeds?: Record<string, any>;

  // ── Professional rider (form step 3) ─────────────────────────────
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isProfessionalRider?: boolean;
  @ApiPropertyOptional() @IsOptional() professionalCredentials?: Record<string, any>;

  // ── Disciplines (form step 4) ─────────────────────────────────────
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) ridingVibe?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) ridingStyles?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) terrainInterests?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) unmountedActivities?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() usagePattern?: string;

  // ── Travel style (form step 5) ────────────────────────────────────
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) travelStyles?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() travelsWithHorses?: string;

  // ── Horses & trailer (form step 6) ───────────────────────────────
  @ApiPropertyOptional({ type: [HorseDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HorseDto)
  horses?: HorseDto[];

  @ApiPropertyOptional() @IsOptional() @IsString() trailerSize?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() truckTrailerLength?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) hookupNeeds?: string[];

  // ── Mark form complete ────────────────────────────────────────────
  @ApiPropertyOptional({ description: 'Set true to mark the preferences form as completed' })
  @IsOptional()
  @IsBoolean()
  markFormCompleted?: boolean;

  // ── Profile photo ─────────────────────────────────────────────────
  @ApiPropertyOptional({ description: 'Profile photo URL (upload to Cloudinary first, then pass the URL)' })
  @IsOptional()
  @IsString()
  profilePhotoUrl?: string | null;
}
