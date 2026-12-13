import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminBadgesService } from './admin-badges.service';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

class BadgeHoldersQueryDto {
  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}

@Controller('admin/badges')
@UseGuards(AdminGuard)
export class AdminBadgesController {
  constructor(private readonly svc: AdminBadgesService) {}

  @Get()
  list() {
    return this.svc.list();
  }

  @Get(':badgeId/holders')
  holders(@Param('badgeId') badgeId: string, @Query() q: BadgeHoldersQueryDto) {
    return this.svc.holders(badgeId, { cursor: q.cursor, limit: q.limit });
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() body: { name?: string; description?: string; icon_url?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.svc.update(id, body, req.user.sub, req.ip ?? null);
  }

  @Post(':badgeId/award')
  async award(
    @Param('badgeId') badgeId: string,
    @Body() body: { user_id: string; reason?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.svc.award(badgeId, body, req.user.sub, req.ip ?? null);
  }

  @Delete(':badgeId/holders/:userId')
  async revoke(
    @Param('badgeId') badgeId: string,
    @Param('userId') userId: string,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.revoke(badgeId, userId, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
