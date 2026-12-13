import { IsString, Length } from 'class-validator';

export class RejectListingBodyDto {
  @IsString() @Length(1, 1000) reason!: string;
}
