import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Public } from '../../common/decorators/public.decorator';
import { SmartSearchService } from './smart-search.service';
import {
  RecommendTripBodyDto,
  SmartSearchBodyDto,
  TripPlanBodyDto,
} from './dto/smart-search.dto';

@ApiTags('Traveler — Smart search')
@ApiBearerAuth('bearer')
@UseGuards(OptionalJwtAuthGuard)
@Controller('traveler/smart-search')
export class SmartSearchController {
  constructor(private readonly service: SmartSearchService) {}

  @Post()
  @Public()
  @HttpCode(200)
  // Each call may ask Claude, so keep one visitor well inside the plan's credits.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Read a trip typed in plain words',
    description:
      'Public. "Sioux Falls to Phoenix with 3 horses, leaving March 12" → kind (route | place | browse), ' +
      'from/to/near (geocoded in `places`), date, nights, horses, people, category ' +
      '(overnight | weekend | day_ride | bucket_list | ride_our_horses), horsesProvided, bigRig. ' +
      'For a route, call POST traveler/smart-search/plan next; for a place, search ' +
      'GET traveler/listings with its latitude/longitude. `readBy` is "ai" when Claude helped.',
  })
  @ApiResponse({ status: 200 })
  interpret(@Body() body: SmartSearchBodyDto, @Req() req: Request) {
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    const here =
      body.latitude !== undefined && body.longitude !== undefined
        ? { latitude: body.latitude, longitude: body.longitude }
        : null;
    return this.service.interpret(body.text, userId, body.today, here);
  }

  @Post('recommend')
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Three curated trips from the trip-chat answers',
    description:
      'Public. For open-ended searches ("recommend a trip for me", `openEnded` on the smart-search ' +
      'result): the app asks when, how long, horses, how far, what sounds fun and who is coming, then ' +
      'posts the answers here. All answers are optional. Returns up to 3 trips in different places, ' +
      'each with a title, a one-line why, and up to 3 stays. Send latitude/longitude for "close by".',
  })
  @ApiResponse({ status: 200 })
  recommend(@Body() body: RecommendTripBodyDto, @Req() req: Request) {
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    return this.service.recommend(body, userId);
  }

  @Post('plan')
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Overnight stops for each night of a drive',
    description:
      'Public. Splits the drive into days of `hoursPerDay` (default 8) and, for each night, ' +
      'returns the town it lands near and up to 6 overnight stops within 50 miles ' +
      '(100 when there are none within 50; `searchedMiles` says which), plus the count of ' +
      'fairgrounds within 50 miles. `arrival` has stays near the destination. With bigRig, ' +
      'Big-rig friendly stops come first.',
  })
  @ApiResponse({ status: 200 })
  @ApiResponse({
    status: 400,
    description: 'Invalid places, or the route could not be driven',
  })
  plan(@Body() body: TripPlanBodyDto) {
    return this.service.planTrip(body);
  }
}
