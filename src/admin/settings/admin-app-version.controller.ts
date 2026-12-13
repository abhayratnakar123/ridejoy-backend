import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AuditLogService } from '../audit/audit-log.service';
import { AppVersionService } from '../../app-version/app-version.service';
import { AppPlatform } from '../../app-version/dto/app-version-query.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

export class UpdateAppVersionDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d+){0,3}$/, { message: 'Use a version like 1.0.7' })
  latestVersion?: string;

  @IsOptional()
  @IsBoolean()
  updateRequired?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  releaseNotes?: string | null;
}

/**
 * Admin control for the apps' "please update" prompt.
 *
 *   GET   admin/app-versions            saved numbers + what each store has live
 *   PATCH admin/app-versions/:platform  set the must-have version / required
 */
@ApiTags('Admin — App versions')
@ApiBearerAuth()
@Controller('admin/app-versions')
@UseGuards(AdminGuard)
export class AdminAppVersionController {
  constructor(
    private readonly versions: AppVersionService,
    private readonly auditLog: AuditLogService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Saved app versions and the live store versions' })
  get() {
    return this.versions.saved();
  }

  @Patch(':platform')
  @ApiOperation({ summary: 'Set the version riders must update to' })
  async update(
    @Param('platform', new ParseEnumPipe(AppPlatform)) platform: AppPlatform,
    @Body() dto: UpdateAppVersionDto,
    @Req() req: AuthedRequest,
  ) {
    await this.versions.update(platform, dto);
    await this.auditLog.write({
      adminUserId: req.user.sub,
      action: 'app_version.update',
      targetType: 'app_version',
      targetId: platform,
      payload: dto,
      ipAddress: req.ip ?? undefined,
    });
    return this.versions.saved();
  }
}
