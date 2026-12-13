import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { QuickBuildDto } from './dto/quick-build.dto';
import {
  QuickBuildService,
  type QuickBuildResult,
} from './quick-build.service';

@ApiTags('Host — Quick build')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('host/quick-build')
export class QuickBuildController {
  constructor(private readonly service: QuickBuildService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Turn tap-to-build onboarding answers into live listings, one per item',
    description:
      'Each item is created, filled, given its photos and published. Items fail independently; ' +
      'a failed item comes back with `error` and, if it got that far, the id of its draft.',
  })
  async build(
    @CurrentUser('id') userId: string,
    @Body() dto: QuickBuildDto,
  ): Promise<{ success: true; data: QuickBuildResult }> {
    return { success: true, data: await this.service.build(userId, dto) };
  }
}
