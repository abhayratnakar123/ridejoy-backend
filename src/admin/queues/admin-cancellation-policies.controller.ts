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
import { AdminCancellationPoliciesService } from './admin-cancellation-policies.service';
import { RejectCancellationPolicyBodyDto } from './dto/reject-cancellation-policy.body.dto';
import {
  CancellationPolicyScope,
  CancellationPolicyStatus,
} from '../../modules/cancellation-policies/entities/cancellation-policy.entity';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin — Cancellation Policies')
@ApiBearerAuth()
@Controller('admin/cancellation-policies')
@UseGuards(AdminGuard)
export class AdminCancellationPoliciesController {
  constructor(private readonly svc: AdminCancellationPoliciesService) {}

  @Get('queue')
  queue(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
    /**
     * `host` or `listing`. Account-wide policies are the heavier approvals and
     * an admin working through them wants them on their own, away from the
     * per-listing traffic. Omit for both.
     */
    @Query('scope') scope?: string,
  ) {
    const statuses = status
      ? (status.split(',') as CancellationPolicyStatus[])
      : undefined;
    const parsedLimit = limit
      ? Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)
      : 50;
    const parsedScope =
      scope === 'host' || scope === 'listing'
        ? (scope as CancellationPolicyScope)
        : undefined;
    return this.svc.queue(statuses, cursor, parsedLimit, q, parsedScope);
  }

  // Declared after 'queue' so the literal path isn't captured as an id.
  @Get(':policyId')
  detail(@Param('policyId') policyId: string) {
    return this.svc.detail(policyId);
  }

  @Post(':policyId/approve')
  async approve(
    @Param('policyId') policyId: string,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.approve(policyId, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':policyId/reject')
  async reject(
    @Param('policyId') policyId: string,
    @Body() body: RejectCancellationPolicyBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.reject(policyId, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
