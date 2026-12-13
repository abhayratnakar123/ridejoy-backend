import {
  Controller,
  Get,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import { AdminReferralsService, ReferrerType } from './admin-referrals.service';

function parseLimit(limit: string | undefined, fallback: number): number {
  return limit
    ? Math.min(Math.max(parseInt(limit, 10) || fallback, 1), 100)
    : fallback;
}

/** Anything other than the two known types means "don't filter". */
function parseReferrerType(type?: string): ReferrerType | undefined {
  return type === 'user' || type === 'partner' ? type : undefined;
}

@ApiTags('Admin - Referrals')
@Controller('admin/referrals')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminReferralsController {
  constructor(private readonly svc: AdminReferralsService) {}

  @Get('leaderboard')
  @ApiOperation({ summary: 'Top referrers by number of users brought on' })
  leaderboard(
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.svc.leaderboard(parseLimit(limit, 50), cursor);
  }

  @Get('partners')
  @ApiOperation({
    summary: 'List referral code owners (imported ambassadors + app users)',
    description:
      'An import row whose email matches an existing account attaches the code to that user rather than creating a partner, so both are listed here. Filter with `type=partner` or `type=user`.',
  })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'type', required: false, enum: ['user', 'partner'] })
  partners(
    @Query('q') q?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('type') type?: string,
  ) {
    return this.svc.listPartners(
      q,
      cursor,
      parseLimit(limit, 50),
      parseReferrerType(type),
    );
  }

  @Get('partners/export')
  @ApiOperation({
    summary: 'Export all referral code owners (partners + users) with codes',
  })
  exportPartners() {
    return this.svc.exportPartners();
  }

  @Post('import')
  @ApiOperation({ summary: 'Bulk-import referrers from an Excel/CSV sheet' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file'))
  import(@UploadedFile() file: Express.Multer.File) {
    return this.svc.importFromFile(file);
  }

  @Get()
  @ApiOperation({ summary: 'List referral edges (who referred whom)' })
  list(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    return this.svc.list(cursor, parseLimit(limit, 50));
  }
}
