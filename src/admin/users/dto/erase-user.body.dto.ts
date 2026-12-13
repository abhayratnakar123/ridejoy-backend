import { IsString, MaxLength, MinLength } from 'class-validator';

export class EraseUserBodyDto {
  /** Why the account is being permanently deleted. Kept in the audit log and
   *  the account deletion log. */
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}
