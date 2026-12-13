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
import { AdminIdVerificationsService } from './admin-id-verifications.service';
import { ListIdVerificationsQueryDto } from './dto/list-id-verifications.query.dto';
import { RejectIdVerificationBodyDto } from './dto/reject-id-verification.body.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/verifications/id')
@UseGuards(AdminGuard)
export class AdminIdVerificationsController {
  constructor(private readonly svc: AdminIdVerificationsService) {}

  @Get('queue')
  queue(@Query() q: ListIdVerificationsQueryDto) {
    return this.svc.queue(q);
  }

  @Post(':id/approve')
  async approve(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.svc.approve(id, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/reject')
  async reject(
    @Param('id') id: string,
    @Body() body: RejectIdVerificationBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.reject(id, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
