import { ApiProperty } from '@nestjs/swagger';
import { IsIn, Matches } from 'class-validator';

const UUID =
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
export const DEFERRED_LINK_PATH = new RegExp(`^(listing|farm)/${UUID}$`);

export class RememberDeferredLinkDto {
  @ApiProperty({ example: 'farm/6f594785-cc1b-4281-990d-f8f3ada4f728' })
  @Matches(DEFERRED_LINK_PATH, {
    message: 'path must be listing/{id} or farm/{id}',
  })
  path!: string;

  @ApiProperty({ enum: ['ios', 'android'] })
  @IsIn(['ios', 'android'])
  platform!: 'ios' | 'android';
}

export class ClaimDeferredLinkDto {
  @ApiProperty({ enum: ['ios', 'android'] })
  @IsIn(['ios', 'android'])
  platform!: 'ios' | 'android';
}
