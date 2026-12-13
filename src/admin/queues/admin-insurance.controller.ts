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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminInsuranceService } from './admin-insurance.service';
import { RejectInsuranceBodyDto } from './dto/reject-insurance.body.dto';
import { InsuranceVerificationStatus } from '../../modules/business-profile/entities/business-profile.entity';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin — Insurance Verification')
@ApiBearerAuth()
@Controller('admin/verifications/insurance')
@UseGuards(AdminGuard)
export class AdminInsuranceController {
  constructor(private readonly svc: AdminInsuranceService) {}

  @Get('queue')
  queue(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
  ) {
    const statuses = status
      ? (status.split(',') as InsuranceVerificationStatus[])
      : undefined;
    const parsedLimit = limit
      ? Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)
      : 50;
    return this.svc.queue(statuses, cursor, parsedLimit, q);
  }

  @Post(':businessProfileId/approve')
  async approve(
    @Param('businessProfileId') businessProfileId: string,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.approve(businessProfileId, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':businessProfileId/reject')
  async reject(
    @Param('businessProfileId') businessProfileId: string,
    @Body() body: RejectInsuranceBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.reject(
      businessProfileId,
      body.reason,
      req.user.sub,
      req.ip ?? null,
    );
    return { ok: true };
  }
}
