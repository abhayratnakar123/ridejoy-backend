import { Equals, IsBoolean, IsString, Length } from 'class-validator';

export class RejectCheckrBodyDto {
  @IsString() @Length(1, 1000) reason!: string;
  // Required FCRA pre-adverse-action confirmation. Must be `true`.
  @IsBoolean()
  @Equals(true, {
    message: 'fcra_pre_adverse_notified must be true before rejecting Checkr',
  })
  fcra_pre_adverse_notified!: boolean;
}
