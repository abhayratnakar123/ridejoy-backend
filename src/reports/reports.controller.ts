import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CreateReportDto } from './dto/create-report.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@Controller('reports')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  // Reporting is a trust-and-safety escape hatch, not a bulk endpoint — a
  // human files a handful at most. Capped low so a script can't flood the
  // moderation queue.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Report a message, a reel or a user',
    description:
      'Pass messageId to report a specific chat message — the reported user and conversation are derived from it, and the caller must be a participant of that thread. Pass memoryId to report a reel; the reported user is its author and no participant check applies, since reels are public. Otherwise pass reportedUserId. Filing the same report twice while one is still open returns the existing report rather than creating a duplicate.',
  })
  @ApiResponse({ status: 201, description: 'The stored report' })
  @ApiResponse({ status: 403, description: 'Not a participant in that thread' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateReportDto) {
    return this.reports.create(userId, dto);
  }

  @Get('mine')
  @ApiOperation({ summary: 'Reports I have filed' })
  listMine(@CurrentUser('id') userId: string) {
    return this.reports.listMine(userId);
  }
}
