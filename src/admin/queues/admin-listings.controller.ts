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
import { AdminListingsService } from './admin-listings.service';
import { ListListingsQueryDto } from './dto/list-listings.query.dto';
import { ApproveListingBodyDto } from './dto/approve-listing.body.dto';
import { RejectListingBodyDto } from './dto/reject-listing.body.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/listings')
@UseGuards(AdminGuard)
export class AdminListingsController {
  constructor(private readonly svc: AdminListingsService) {}

  @Get('queue')
  queue(@Query() q: ListListingsQueryDto) {
    return this.svc.queue(q);
  }

  // Declared after 'queue' so that literal segment still wins the match.
  @Get(':id')
  detail(@Param('id') id: string) {
    return this.svc.detail(id);
  }

  @Post(':id/approve')
  async approve(
    @Param('id') id: string,
    @Body() body: ApproveListingBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.approve(
      id,
      req.user.sub,
      req.ip ?? null,
      body?.cancellation_override_reason ?? null,
    );
    return { ok: true };
  }

  @Post(':id/reject')
  async reject(
    @Param('id') id: string,
    @Body() body: RejectListingBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.reject(id, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/request-changes')
  async requestChanges(
    @Param('id') id: string,
    @Body() body: RejectListingBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.requestChanges(
      id,
      body.reason,
      req.user.sub,
      req.ip ?? null,
    );
    return { ok: true };
  }

  @Post(':id/unpublish')
  async unpublish(
    @Param('id') id: string,
    @Body() body: RejectListingBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.unpublish(id, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
