import {
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { BadgesService } from './badges.service';
import { UserBadgeDto } from './dto/badge-response.dto';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';

/**
 * Values accepted by `?audience=`. Deliberately excludes `both` — that is a
 * property a badge can have, not a profile a user can be switched into, and
 * `both` badges are returned under either filter anyway.
 */
const AudienceFilter = { traveler: 'traveler', host: 'host' } as const;
type AudienceFilter = (typeof AudienceFilter)[keyof typeof AudienceFilter];

const AUDIENCE_QUERY = {
  name: 'audience',
  required: false,
  enum: Object.values(AudienceFilter),
  description:
    "Scope the list to one profile of a dual-role account, for the app's traveler/host switch. Badges with audience `both` are included either way. Omit for the combined list.",
} as const;

@ApiTags('Badges')
@Controller()
export class BadgesController {
  constructor(private readonly badges: BadgesService) {}

  @Get('me/badges')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "List the current user's badges with earned status and progress",
  })
  @ApiQuery(AUDIENCE_QUERY)
  @ApiResponse({ status: 200, type: [UserBadgeDto] })
  async listMine(
    @CurrentUser('id') userId: string,
    @Query('audience', new ParseEnumPipe(AudienceFilter, { optional: true }))
    audience?: AudienceFilter,
  ): Promise<UserBadgeDto[]> {
    // Lazy award pass: time-based badges (anniversaries, founder window) have
    // no domain event to hook, so opening the badge screen is their trigger.
    // evaluateForUser is idempotent and swallows per-badge errors. Runs
    // unfiltered on purpose — the user still earns badges for the profile they
    // aren't currently looking at.
    await this.badges.evaluateForUser(userId).catch(() => undefined);
    return this.badges.listForUser(userId, { audience });
  }

  @Get('users/:userId/badges')
  @Public()
  @ApiOperation({
    summary: 'List badges a user has earned (public profile view)',
  })
  @ApiParam({ name: 'userId', description: 'User UUID' })
  @ApiQuery(AUDIENCE_QUERY)
  @ApiResponse({ status: 200, type: [UserBadgeDto] })
  listForUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('audience', new ParseEnumPipe(AudienceFilter, { optional: true }))
    audience?: AudienceFilter,
  ): Promise<UserBadgeDto[]> {
    return this.badges.listForUser(userId, { earnedOnly: true, audience });
  }
}
