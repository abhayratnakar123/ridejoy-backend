import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class QuestionnaireStepDto {
  /** CMS `stepOrder` these answers belong to. */
  @IsInt()
  @Min(1)
  currentStep!: number;

  @IsObject()
  answers!: Record<string, unknown>;
}

export class SaveQuestionnaireDto {
  @IsString()
  formId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => QuestionnaireStepDto)
  steps!: QuestionnaireStepDto[];
}

export class CompleteQuestionnaireDto {
  @IsString()
  formId!: string;
}
