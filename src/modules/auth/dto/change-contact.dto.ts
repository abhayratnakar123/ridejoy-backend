import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsString,
  IsUUID,
  Matches,
  ValidateIf,
} from 'class-validator';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';
import {
  ContactChangeStage,
  ContactChangeType,
} from '../entities/contact-change-request.entity';

export class StartContactChangeDto {
  @ApiProperty({
    enum: ContactChangeType,
    description: 'Which verified contact to change',
  })
  @IsEnum(ContactChangeType)
  type!: ContactChangeType;

  @ApiPropertyOptional({
    example: 'new.address@example.com',
    description: 'Required when type is "email"',
  })
  @ValidateIf((o: StartContactChangeDto) => o.type === ContactChangeType.email)
  @NormalizeEmail()
  @IsEmail({}, { message: 'newEmail must be a valid email address' })
  newEmail?: string;

  @ApiPropertyOptional({
    example: '+14155550123',
    description: 'Required when type is "phone". E.164 format.',
  })
  @ValidateIf((o: StartContactChangeDto) => o.type === ContactChangeType.phone)
  @IsString()
  @Matches(/^\+[1-9]\d{1,14}$/, {
    message: 'newPhone must be in E.164 format (e.g., +14155550123)',
  })
  newPhone?: string;
}

export class VerifyContactChangeDto {
  @ApiProperty({ description: 'Id returned by /change-contact/start' })
  @IsUUID()
  requestId!: string;

  @ApiProperty({ example: '123456', description: '6-digit code' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code!: string;
}

export class ResendContactChangeDto {
  @ApiProperty({ description: 'Id returned by /change-contact/start' })
  @IsUUID()
  requestId!: string;
}

/** Shape returned by every step, so the app can drive the flow off one object. */
export class ContactChangeStatusDto {
  @ApiProperty() requestId!: string;
  @ApiProperty({ enum: ContactChangeType }) type!: ContactChangeType;
  @ApiProperty({ enum: ContactChangeStage }) stage!: ContactChangeStage;

  @ApiProperty({
    description:
      'Masked destination the current code was sent to — the old contact at stage "pending_current", the new one at "pending_new".',
    example: 'a•••@example.com',
  })
  sentTo!: string;

  @ApiProperty({ description: 'Masked value being changed to' })
  newValue!: string;

  @ApiProperty({ description: 'When the code in flight stops working' })
  codeExpiresAt!: Date;

  @ApiProperty({ description: 'When the whole request stops being resumable' })
  expiresAt!: Date;

  @ApiProperty({ description: 'Resends left on this request' })
  resendsRemaining!: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'The code itself — populated outside production only, for dev and testing. Always null in production.',
  })
  code?: string | null;
}
