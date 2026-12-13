import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminHostProfileStatusService } from './admin-host-profile-status.service';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/hosts/:id/profile-status')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminHostProfileStatusController {
  constructor(private readonly svc: AdminHostProfileStatusService) {}

  @Get()
  @ApiOperation({
    summary: "Whether the host's profile is complete, and what is missing",
  })
  status(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.status(id);
  }

  @Post('reminder')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Email the host a reminder listing the profile steps left to do',
  })
  remind(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.sendReminder(id, req.user, req.ip ?? null);
  }
}
