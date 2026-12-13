import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { AppVersionService } from './app-version.service';
import { AppVersionQueryDto } from './dto/app-version-query.dto';
import { AppVersionResponseDto } from './dto/app-version-response.dto';

@ApiTags('App Version')
@Controller('app-version')
export class AppVersionController {
  constructor(private readonly appVersionService: AppVersionService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'Current published app versions and force-update flags',
    description:
      'Called by the mobile apps on launch. Returns the latest and minimum supported version ' +
      'for both platforms. Pass `platform` and `currentVersion` to have the server decide ' +
      'whether this particular client must update, instead of comparing on-device.',
  })
  @ApiOkResponse({ type: AppVersionResponseDto })
  getVersions(
    @Query() query: AppVersionQueryDto,
  ): Promise<AppVersionResponseDto> {
    return this.appVersionService.getVersions(
      query.platform,
      query.currentVersion,
    );
  }
}
