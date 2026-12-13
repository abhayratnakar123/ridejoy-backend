import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { PlatformSettingsService } from '../../settings/platform-settings.service';
import { UpdateFeesDto } from '../../settings/dto/update-fees.dto';
import { AuditLogService } from '../audit/audit-log.service';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin — Settings')
@ApiBearerAuth()
@Controller('admin/settings')
@UseGuards(AdminGuard)
export class AdminSettingsController {
  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly auditLog: AuditLogService,
  ) {}

  @Get('fees')
  @ApiOperation({ summary: 'Get current marketplace fees' })
  @ApiResponse({ status: 200, description: 'Current fees' })
  async getFees() {
    // Plain value: the global ResponseInterceptor adds the { success, data }
    // envelope. Wrapping here too nested it twice, so the admin read
    // `data.data` and the fee inputs came up empty.
    return this.settings.getFees();
  }

  @Patch('fees')
  @ApiOperation({
    summary: 'Update marketplace fees',
    description:
      'Sets the traveler service fee and/or host service fee (percentages). ' +
      'Send either or both fields. The traveler fee feeds price quotes; the host fee is deducted from host payouts.',
  })
  @ApiResponse({ status: 200, description: 'Fees updated' })
  async updateFees(@Body() dto: UpdateFeesDto, @Req() req: AuthedRequest) {
    const fees = await this.settings.updateFees(dto);
    await this.auditLog.write({
      adminUserId: req.user.sub,
      action: 'platform.fees.update',
      targetType: 'platform_settings',
      targetId: 'singleton',
      payload: dto,
      ipAddress: req.ip ?? undefined,
    });
    return fees;
  }
}
