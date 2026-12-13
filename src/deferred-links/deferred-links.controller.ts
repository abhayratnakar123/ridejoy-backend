import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator';
import {
  ClaimDeferredLinkDto,
  RememberDeferredLinkDto,
} from './dto/deferred-link.dto';
import { DeferredLinksService } from './deferred-links.service';

function clientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || '';
}

@ApiTags('Deferred links')
@Controller('deferred-links')
export class DeferredLinksController {
  constructor(private readonly service: DeferredLinksService) {}

  @Post()
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Remember a share link opened on a phone without the app',
  })
  async remember(
    @Body() dto: RememberDeferredLinkDto,
    @Req() req: Request,
  ): Promise<void> {
    const ip = clientIp(req);
    if (ip) await this.service.remember(ip, dto.platform, dto.path);
  }

  @Post('claim')
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'First app launch: the share link this phone opened before installing, if any',
  })
  async claim(
    @Body() dto: ClaimDeferredLinkDto,
    @Req() req: Request,
  ): Promise<{ path: string | null }> {
    const ip = clientIp(req);
    return { path: ip ? await this.service.claim(ip, dto.platform) : null };
  }
}
