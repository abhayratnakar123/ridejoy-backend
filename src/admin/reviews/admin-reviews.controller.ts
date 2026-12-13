import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminReviewsService } from './admin-reviews.service';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/reviews')
@UseGuards(AdminGuard)
export class AdminReviewsController {
  constructor(private readonly svc: AdminReviewsService) {}

  @Get('queue')
  queue(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.svc.queue({
      status,
      cursor,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Post(':id/publish')
  async publish(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.svc.publish(id, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/unpublish')
  async unpublish(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Req() req: AuthedRequest,
  ) {
    await this.svc.unpublish(id, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/redact')
  async redact(
    @Param('id') id: string,
    @Body() body: { text: string },
    @Req() req: AuthedRequest,
  ) {
    await this.svc.redact(id, body.text, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
