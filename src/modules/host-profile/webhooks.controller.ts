import {
  BadRequestException,
  Controller,
  Post,
  Req,
  Headers,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { HostProfileService } from './host-profile.service';
import { Public } from '../../common/decorators/public.decorator';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly hostProfileService: HostProfileService) {}

  @Post('checkr')
  @Public()
  @ApiOperation({ summary: 'Checkr webhook endpoint' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  @ApiResponse({ status: 403, description: 'Invalid signature' })
  async handleCheckrWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-checkr-signature') signature: string,
  ): Promise<{ received: boolean }> {
    // Signature is computed over the raw bytes; the parsed body can't verify it.
    if (!req.rawBody) {
      throw new BadRequestException('Missing request body');
    }
    return this.hostProfileService.handleCheckrWebhook(req.rawBody, signature);
  }
}
