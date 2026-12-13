import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { ListFairgroundsQueryDto } from './dto/list-fairgrounds.query.dto';
import { FairgroundsService } from './fairgrounds.service';
import { RouteFairgroundsBodyDto } from './dto/route-fairgrounds.body.dto';

@Public()
@ApiTags('Fairgrounds')
@Controller('fairgrounds')
export class FairgroundsController {
  constructor(private readonly svc: FairgroundsService) {}

  @Get()
  @ApiOperation({
    summary: 'List published fairgrounds',
    description:
      'Filter by state, name/city search, or distance (near_lat, near_lng, radius in miles). Page with next_cursor.',
  })
  list(@Query() q: ListFairgroundsQueryDto) {
    return this.svc.list(q);
  }

  @Post('route')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Discover fairgrounds along a driving route',
    description:
      'Same body as POST /parks/route. Returns the route geometry and published fairgrounds within ' +
      'buffer_miles (default 50) of it, in trip order. Only the state and q filters apply.',
  })
  route(@Body() body: RouteFairgroundsBodyDto) {
    return this.svc.routeDiscovery(body);
  }

  @Get(':slug')
  @ApiOperation({ summary: 'A published fairground with photos, arenas and upcoming events' })
  detail(@Param('slug') slug: string) {
    return this.svc.detail(slug);
  }
}
