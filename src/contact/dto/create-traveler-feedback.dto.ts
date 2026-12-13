import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class FeedbackAnswerDto {
  @ApiProperty({ example: 'Tell me about your horses!' })
  @IsString()
  @MaxLength(300)
  question!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(4000)
  answer!: string;
}

export class CreateTravelerFeedbackDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  firstName?: string;

  @ApiProperty({ description: 'Where to send the thank-you discount' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ type: [FeedbackAnswerDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => FeedbackAnswerDto)
  answers!: FeedbackAnswerDto[];
}
