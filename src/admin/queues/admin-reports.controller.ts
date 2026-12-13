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
import { AdminReportsService } from './admin-reports.service';
import { ListReportsQueryDto } from './dto/list-reports.query.dto';
import {
  DismissReportBodyDto,
  ResolveReportBodyDto,
  RestoreContentBodyDto,
} from './dto/resolve-report.body.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/verifications/reports')
@UseGuards(AdminGuard)
export class AdminReportsController {
  constructor(private readonly svc: AdminReportsService) {}

  @Get('queue')
  queue(@Query() q: ListReportsQueryDto) {
    return this.svc.queue(q);
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.svc.detail(id);
  }

  @Post(':id/claim')
  async claim(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.svc.claim(id, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/resolve')
  async resolve(
    @Param('id') id: string,
    @Body() body: ResolveReportBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.resolve(
      id,
      body.resolution,
      body.admin_notes,
      req.user.sub,
      req.ip ?? null,
      body.remove_content,
    );
    return { ok: true };
  }

  /** Undo a takedown. Separate from resolve/dismiss on purpose: restoring the
   *  video and closing the complaint are different decisions. */
  @Post(':id/restore-content')
  async restoreContent(
    @Param('id') id: string,
    @Body() body: RestoreContentBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.restoreContent(
      id,
      body.admin_notes,
      req.user.sub,
      req.ip ?? null,
    );
    return { ok: true };
  }

  @Post(':id/dismiss')
  async dismiss(
    @Param('id') id: string,
    @Body() body: DismissReportBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.dismiss(id, body.admin_notes, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
