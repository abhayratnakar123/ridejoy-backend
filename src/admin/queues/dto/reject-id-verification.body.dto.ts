import { IsString, Length } from 'class-validator';

export class RejectIdVerificationBodyDto {
  @IsString() @Length(1, 1000) reason!: string;
}
