import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  ParseUUIDPipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
  ApiBearerAuth,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { isBotUserAgent } from '../../common/utils/bot-user-agent';
import { TravelerListingsService } from './traveler-listings.service';
import { ListingSearchDto } from './dto/listing-search.dto';
import { RouteListingsBodyDto } from './dto/route-listings.body.dto';
import { AmenityCatalogResponseDto } from './dto/amenity-catalog.dto';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Public } from '../../common/decorators/public.decorator';
import { getAmenityCatalog } from '../properties/listing-config.constants';

@ApiTags('Traveler — Browse Listings')
@ApiBearerAuth('bearer')
@UseGuards(OptionalJwtAuthGuard)
@Controller('traveler/listings')
export class TravelerListingsController {
  constructor(private readonly service: TravelerListingsService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'Browse published listings',
    description:
      'Public endpoint — auth optional. When a valid JWT is supplied each listing includes isFavorited.',
  })
  @ApiResponse({
    status: 200,
    description: 'Paginated list of published properties',
  })
  async browse(@Query() dto: ListingSearchDto, @Req() req: Request) {
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    return this.service.findPublished(dto, userId, {
      track: isTravelerSearch(req),
    });
  }

  @Post('route')
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Published listings along a driving route',
    description:
      'Public. Takes the same body as POST /parks/route (buffer_miles defaults to 25 here, not 50). ' +
      'Clients call both endpoints in parallel for one trip; the driving route is computed once and ' +
      'shared between them. Listings are ordered by route_position (0 = start, 1 = destination). ' +
      'Optional filters narrow the listings: state plus every GET /traveler/listings filter except ' +
      'the radius search and paging (city, checkIn/checkOut, priceMin/priceMax, amenities, guests, ' +
      'horses, privacyType, propertyType, listingCategory, minBedrooms, minBeds, minBathrooms, ' +
      'minRating, petsAllowed). The park filters are accepted but do not affect listings.',
  })
  @ApiResponse({
    status: 200,
    description: 'Listings within buffer_miles of the route',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid coordinates, or OSRM could not route',
  })
  findAlongRoute(@Body() body: RouteListingsBodyDto) {
    return this.service.findAlongRoute(body);
  }

  // NOTE: must stay declared before ':propertyId' so the static path wins.
  @Get('amenities')
  @Public()
  @ApiOperation({
    summary: 'Amenity catalog for search filters',
    description:
      'Public, static. Every filterable amenity grouped for the filter UI. ' +
      'Pass the selected keys to GET /traveler/listings?amenities=key1,key2 — ' +
      'the same keys are recorded in search analytics, so filters and ' +
      'amenity-demand tracking stay consistent.',
  })
  @ApiResponse({ status: 200, type: AmenityCatalogResponseDto })
  getAmenities(): AmenityCatalogResponseDto {
    const groups = getAmenityCatalog();
    return {
      groups,
      total: groups.reduce((n, g) => n + g.amenities.length, 0),
    };
  }

  @Get(':propertyId')
  @Public()
  @ApiOperation({
    summary: 'Get full detail for a published listing',
    description:
      'Public endpoint — auth optional. When a valid JWT is supplied the response includes isFavorited. ' +
      'The `calendar` block is the same feed as GET :propertyId/booked-dates over the same ' +
      'today → +1 year window (plus seasonStart/seasonEnd), so the two never disagree. ' +
      "`businessId` is the host's business profile id for GET /traveler/businesses/:id/listings. " +
      'It is returned whenever the host has a business profile and is NOT gated on ' +
      'verification, so that endpoint can still 404 for it; null only when the host ' +
      'has no business profile.',
  })
  @ApiParam({ name: 'propertyId', type: String })
  @ApiResponse({ status: 200, description: 'Full property detail' })
  @ApiResponse({ status: 404, description: 'Not found / not published' })
  async getOne(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Req() req: Request,
  ) {
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    return this.service.findOnePublished(propertyId, userId);
  }

  @Get(':propertyId/booked-dates')
  @Public()
  @ApiOperation({
    summary: 'Get all unavailable dates for a property calendar',
    description:
      '`availableDates` is the bookable set — every date that passed all four ' +
      'checks: the range the host selected (select_dates), the season ' +
      '(seasonStart/seasonEnd, repeating yearly when seasonRecurring), host ' +
      'blackout dates, and existing bookings. `unitsLeftByDate` is keyed on ' +
      'exactly those dates, so a missing key means "not bookable". ' +
      '`unavailableDates` is the inverse, and its three parts are returned ' +
      'separately so the UI can say why a date is closed: `closedDates` (host ' +
      'never opened it), `blockedDates` (host blackout), `soldOutDates` (no ' +
      'unit left). ' +
      '`bookedRanges` is raw booking data and is NOT the unavailable set: on a ' +
      'multi-unit property a date appears there while units are still free. ' +
      'Use `from` and `to` to limit the range (defaults to today → +1 year); ' +
      'both bounds are inclusive.',
  })
  @ApiParam({ name: 'propertyId', type: String })
  @ApiQuery({
    name: 'from',
    required: false,
    example: '2026-06-01',
    description: 'Start of range (YYYY-MM-DD)',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    example: '2026-12-31',
    description: 'End of range (YYYY-MM-DD)',
  })
  @ApiResponse({ status: 200, description: 'Booked ranges and blocked dates' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async getBookedDates(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    return this.service.getBookedDates(propertyId, from, to, userId);
  }

  @Get(':propertyId/availability')
  @Public()
  @ApiOperation({
    summary: 'Check if specific dates are available',
    description:
      'Returns available=true/false plus `unitsLeft` / `unitsTotal` — the number of units (rooms / cabins / stalls) still free on the tightest night of the range. Pass `units` to ask for more than one. ' +
      'Applies the same gates as checkout, in order: the host must have opened the dates (`closedDates` lists any they did not), no host blackout (`blockedDates`), then capacity. ' +
      'Pass `guests` (and `horses`) and the answer also tells you whether the stay would need host approval: a party larger than the host’s stated maximum is still bookable, but only as a request — `available` stays true and `requiresApproval` becomes true, with `overageMessage` to show before the payment step. ' +
      'Omit `guests` and the response is identical to what it was before that existed.',
  })
  @ApiParam({ name: 'propertyId', type: String })
  @ApiQuery({ name: 'checkIn', required: true, example: '2026-07-01' })
  @ApiQuery({ name: 'checkOut', required: true, example: '2026-07-05' })
  @ApiQuery({ name: 'units', required: false, example: 1 })
  @ApiQuery({
    name: 'guests',
    required: false,
    example: 6,
    description:
      'Party size. Supply it to learn whether the stay needs host approval.',
  })
  @ApiQuery({ name: 'horses', required: false, example: 2 })
  @ApiResponse({ status: 200, description: 'Availability result' })
  async checkAvailability(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Req() req: Request,
    @Query('checkIn') checkIn: string,
    @Query('checkOut') checkOut: string,
    @Query('units') units?: string,
    @Query('guests') guests?: string,
    @Query('horses') horses?: string,
  ) {
    const positive = (raw: string | undefined, fallback: number) => {
      const n = Number.parseInt(raw ?? '', 10);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    const nonNegative = (raw: string | undefined, fallback: number) => {
      const n = Number.parseInt(raw ?? '', 10);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };
    return this.service.checkAvailability(
      propertyId,
      checkIn,
      checkOut,
      positive(units, 1),
      {
        // Left undefined when absent — that is what keeps the old response
        // shape for clients that never ask about the party.
        guests: guests === undefined ? undefined : positive(guests, 1),
        horses: nonNegative(horses, 0),
      },
      (req.user as { id?: string } | undefined)?.id ?? null,
    );
  }

  @Get(':propertyId/slots')
  @Public()
  @ApiOperation({
    summary: 'List day-experience time slots for a date',
    description:
      "For a day-experience listing with recurring time slots configured, returns each slot for `date`'s weekday with its own guest capacity and how many seats remain. Returns an empty array for listings with no slots configured, or when `date`'s weekday is not one the host opened.",
  })
  @ApiParam({ name: 'propertyId', type: String })
  @ApiQuery({ name: 'date', required: true, example: '2026-07-04' })
  @ApiResponse({ status: 200, description: 'Configured slots for that date' })
  async getExperienceSlots(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('date') date: string,
  ) {
    return this.service.getExperienceSlots(propertyId, date);
  }
}

/**
 * Whether a browse request is a traveler searching, for traveler insights.
 * Website page renders (state pages, park pages, farm pages, the sitemap)
 * mark themselves with `x-ridejoy-render: page`; robots are told apart by
 * the visitor's browser (forwarded by the website as `x-visitor-ua`, or the
 * caller's own user agent from the app).
 */
export function isTravelerSearch(req: Request): boolean {
  if (req.headers['x-ridejoy-render'] === 'page') return false;
  const forwarded = req.headers['x-visitor-ua'];
  const ua =
    typeof forwarded === 'string' ? forwarded : req.headers['user-agent'];
  return !isBotUserAgent(ua);
}
