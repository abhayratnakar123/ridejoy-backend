import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MessageAttachmentType } from '../entities/message.entity';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_FILE_NAME_LENGTH,
} from '../message-attachments';

export class SendMessageDto {
  @ApiPropertyOptional({ description: 'Message text', maxLength: 4000 })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string;

  @ApiPropertyOptional({
    description:
      'Cloudinary URL of an already-uploaded image or document. Send `attachmentType` alongside it for anything that is not an image.',
  })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(1000)
  attachmentUrl?: string;

  @ApiPropertyOptional({
    description:
      'What the attachment is. Omit for an image — older clients that send only attachmentUrl keep working.',
    enum: MessageAttachmentType,
    default: MessageAttachmentType.image,
  })
  @IsOptional()
  @IsEnum(MessageAttachmentType)
  attachmentType?: MessageAttachmentType;

  /*
   * Required for documents: the whitelist is the only control we have over what
   * gets attached, because the upload goes straight to Cloudinary and never
   * passes through this API. Optional for images, where the app can rely on the
   * renderer, but still whitelisted whenever it is supplied.
   */
  @ApiPropertyOptional({
    description:
      'Mime type of the attachment. Required when attachmentType is "file".',
    enum: ALLOWED_ATTACHMENT_MIME_TYPES,
  })
  @ValidateIf(
    (o: SendMessageDto) =>
      o.attachmentType === MessageAttachmentType.file ||
      o.mimeType !== undefined,
  )
  @IsIn(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[], {
    message: `mimeType is required for documents and must be one of: ${ALLOWED_ATTACHMENT_MIME_TYPES.join(', ')}`,
  })
  mimeType?: string;

  @ApiPropertyOptional({
    description:
      'Original file name, shown as the bubble label. Falls back to the name in the URL when omitted.',
    maxLength: MAX_FILE_NAME_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_FILE_NAME_LENGTH)
  fileName?: string;

  @ApiPropertyOptional({
    description:
      'Size in bytes, for display. Advisory — the real cap lives on the upload preset.',
    maximum: MAX_ATTACHMENT_SIZE_BYTES,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_ATTACHMENT_SIZE_BYTES)
  fileSize?: number;

  @ApiPropertyOptional({
    description:
      'Client-generated idempotency key. Resending the same key returns the original message instead of creating a duplicate.',
    maxLength: 64,
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientMessageId?: string;
}
