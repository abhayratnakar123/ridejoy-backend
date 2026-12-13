import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import { AdminEarlyAccessService } from './admin-early-access.service';

@ApiTags('Admin - Early Access')
@Controller('admin/early-access')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminEarlyAccessController {
  constructor(private readonly svc: AdminEarlyAccessService) {}

  @Get('signups')
  @ApiOperation({ summary: 'List early-access signups' })
  signups(
    @Query('intent') intent?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
  ) {
    const parsedLimit = limit
      ? Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)
      : 50;
    return this.svc.list(intent, cursor, parsedLimit, q);
  }
}
