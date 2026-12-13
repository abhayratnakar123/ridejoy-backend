import { IsString, Length } from 'class-validator';

export class RejectInsuranceBodyDto {
  @IsString() @Length(1, 1000) reason!: string;
}
