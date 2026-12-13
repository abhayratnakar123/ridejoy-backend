import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ParksService } from './parks.service';
import { ListParksQueryDto } from './dto/list-parks.query.dto';
import { RouteParksBodyDto } from './dto/route-parks.body.dto';
import { Public } from '../common/decorators/public.decorator';

@Public()
@ApiTags('Parks')
@Controller('parks')
export class ParksController {
  constructor(private readonly svc: ParksService) {}

  // The browse map pages through parks every time the rider pans, so the global
  // 100/min budget ran out mid-pan and the app showed a raw 429. Read-only and
  // public, so a higher ceiling here is safe.
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get()
  @ApiOperation({ summary: 'List parks (paginated, cursor-based)' })
  @ApiResponse({
    status: 200,
    description: 'Paginated list of parks. Use next_cursor for the next page.',
    schema: {
      type: 'object',
      properties: {
        data: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              parkCode: { type: 'string', example: 'yose' },
              fullName: { type: 'string', example: 'Yosemite National Park' },
              name: { type: 'string', nullable: true },
              designation: { type: 'string', nullable: true },
              description: { type: 'string', nullable: true },
              states: { type: 'array', items: { type: 'string' } },
              location: { type: 'object', nullable: true, properties: { lat: { type: 'number' }, lng: { type: 'number' } } },
              hasHorseActivity: { type: 'boolean' },
              hasHorseCamping: { type: 'boolean' },
              distance_miles: { type: 'number', nullable: true },
              photos: { type: 'array', items: { type: 'object', properties: { npsSourceUrl: { type: 'string' }, r2Path: { type: 'string', nullable: true }, altText: { type: 'string', nullable: true } } } },
            },
          },
        },
        next_cursor: { type: 'string', nullable: true },
      },
    },
  })
  list(@Query() q: ListParksQueryDto) {
    return this.svc.list(q);
  }

  @Post('route')
  @ApiOperation({
    summary: 'Discover parks along a driving route',
    description:
      'Optional filters narrow the parks: state, q, has_horse_camping, has_horse_trails, ' +
      'min_rideable_miles, max_rideable_miles — same names and meaning as GET /parks. ' +
      'The listing filters (city, checkIn/checkOut, priceMin/priceMax, amenities, guests, horses, ' +
      'privacyType, propertyType, listingCategory, minBedrooms, minBeds, minBathrooms, minRating, ' +
      'petsAllowed) are accepted so one body can be sent to both route endpoints, but do not affect parks.',
  })
  @ApiResponse({ status: 200, description: 'Route geometry and nearby parks' })
  route(@Body() body: RouteParksBodyDto) {
    return this.svc.routeDiscovery(body);
  }

  @Get(':parkCode')
  @ApiOperation({ summary: 'Get full park detail by park code' })
  @ApiResponse({ status: 200, description: 'Park detail with photos, alerts, and summaries' })
  @ApiResponse({ status: 404, description: 'Park not found' })
  detail(@Param('parkCode') parkCode: string) {
    return this.svc.detail(parkCode);
  }

  @Get(':parkCode/campgrounds')
  @ApiOperation({ summary: 'List campgrounds for a park' })
  @ApiResponse({ status: 200, description: 'List of campgrounds' })
  campgrounds(@Param('parkCode') parkCode: string) {
    return this.svc.listCampgrounds(parkCode);
  }

  @Get(':parkCode/trails')
  @ApiOperation({ summary: 'List trails for a park' })
  @ApiResponse({ status: 200, description: 'List of trails' })
  trails(
    @Param('parkCode') parkCode: string,
    @Query('horse_only') horseOnly?: string,
  ) {
    return this.svc.listTrails(parkCode, { horseOnly: horseOnly === 'true' });
  }

  @Get(':parkCode/places')
  @ApiOperation({ summary: 'List places and water features for a park' })
  @ApiResponse({ status: 200, description: 'List of POIs and water features' })
  places(@Param('parkCode') parkCode: string) {
    return this.svc.listPoisAndWater(parkCode);
  }

  @Get(':parkCode/things-to-do')
  @ApiOperation({ summary: 'List things to do in a park' })
  @ApiResponse({ status: 200, description: 'List of activities' })
  thingsToDo(@Param('parkCode') parkCode: string) {
    return this.svc.listThingsToDo(parkCode);
  }

  @Get(':parkCode/visitor-centers')
  @ApiOperation({ summary: 'List visitor centers for a park' })
  @ApiResponse({ status: 200, description: 'List of visitor centers' })
  visitorCenters(@Param('parkCode') parkCode: string) {
    return this.svc.listVisitorCenters(parkCode);
  }

  @Get(':parkCode/webcams')
  @ApiOperation({ summary: 'List webcams for a park' })
  @ApiResponse({ status: 200, description: 'List of webcams' })
  webcams(@Param('parkCode') parkCode: string) {
    return this.svc.listWebcams(parkCode);
  }
}
