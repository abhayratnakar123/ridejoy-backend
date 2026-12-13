import { IsString, Length } from 'class-validator';

export class RejectCancellationPolicyBodyDto {
  /** Shown to the host verbatim, so it has to say what to change. */
  @IsString()
  @Length(1, 1000)
  reason!: string;
}
