import { IsString, MinLength } from 'class-validator';

export class SuspendUserBodyDto {
  @IsString()
  @MinLength(1)
  reason!: string;
}
