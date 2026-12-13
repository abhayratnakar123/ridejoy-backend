import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/**
 * One saved horse, in the exact shape the app's onboarding form writes to
 * `traveler_profiles.horses` and the form submission's `horses` answer, so a
 * horse added on the website shows in the app and vice versa.
 */
export class SavedHorseDto {
  @ApiProperty({ description: 'Client-generated UUID; bookings reference it as savedHorseIds' })
  @IsUUID()
  id!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) name?: string;
  @ApiProperty() @IsString() @MaxLength(80) breed!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) breedOther?: string;
  @ApiProperty() @IsString() @MaxLength(40) gender!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) size?: string;
  @ApiProperty({ description: 'e.g. "March 15, 2010"' }) @IsString() @MaxLength(40) birthdayLabel!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) photoUri?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) healthCertificateUri?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) healthCertificateFileName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) vaccinationRecordUri?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) vaccinationRecordFileName?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() foreverLoved?: boolean;
}

export class ReplaceSavedHorsesDto {
  @ApiProperty({ type: [SavedHorseDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SavedHorseDto)
  horses!: SavedHorseDto[];
}
