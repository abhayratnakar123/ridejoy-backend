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
import { AdminCheckrService } from './admin-checkr.service';
import { ListCheckrQueryDto } from './dto/list-checkr.query.dto';
import { RejectCheckrBodyDto } from './dto/reject-checkr.body.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/verifications/checkr')
@UseGuards(AdminGuard)
export class AdminCheckrController {
  constructor(private readonly svc: AdminCheckrService) {}

  @Get('queue')
  queue(@Query() q: ListCheckrQueryDto) {
    return this.svc.queue(q);
  }

  @Post(':userId/approve')
  async approve(@Param('userId') userId: string, @Req() req: AuthedRequest) {
    await this.svc.approve(userId, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':userId/reject')
  async reject(
    @Param('userId') userId: string,
    @Body() body: RejectCheckrBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.reject(
      userId,
      body.reason,
      body.fcra_pre_adverse_notified,
      req.user.sub,
      req.ip ?? null,
    );
    return { ok: true };
  }
}
