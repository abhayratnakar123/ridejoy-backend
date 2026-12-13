import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminParkChildrenService } from './admin-park-children.service';
import {
  AlertDto,
  CampgroundDto,
  TrailDto,
  TrailListQueryDto,
  UpdateAlertDto,
  UpdateCampgroundDto,
  UpdateTrailDto,
} from './dto/park-children.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

/** Campgrounds, trails and alerts of a single park. */
@ApiTags('Admin / Parks')
@ApiBearerAuth()
@Controller('admin/parks/:parkCode')
@UseGuards(AdminGuard)
export class AdminParkChildrenController {
  constructor(private readonly svc: AdminParkChildrenService) {}

  private actor(req: AuthedRequest) {
    return { adminUserId: req.user.sub, ipAddress: req.ip ?? null };
  }

  // Campgrounds -------------------------------------------------------------

  @Get('campgrounds')
  listCampgrounds(@Param('parkCode') parkCode: string) {
    return this.svc.listCampgrounds(parkCode);
  }

  @Post('campgrounds')
  @ApiOperation({ summary: 'Add a campground by hand' })
  createCampground(
    @Param('parkCode') parkCode: string,
    @Body() body: CampgroundDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.createCampground(parkCode, body, this.actor(req));
  }

  @Patch('campgrounds/:id')
  updateCampground(
    @Param('parkCode') parkCode: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCampgroundDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateCampground(parkCode, id, body, this.actor(req));
  }

  @Delete('campgrounds/:id')
  @ApiOperation({ summary: 'Delete a hand-made campground, or switch off an NPS one' })
  removeCampground(
    @Param('parkCode') parkCode: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.removeCampground(parkCode, id, this.actor(req));
  }

  // Trails --------------------------------------------------------------------

  @Get('trails')
  listTrails(@Param('parkCode') parkCode: string, @Query() query: TrailListQueryDto) {
    return this.svc.listTrails(parkCode, query);
  }

  @Post('trails')
  @ApiOperation({ summary: 'Add a trail by hand (geometry optional)' })
  createTrail(
    @Param('parkCode') parkCode: string,
    @Body() body: TrailDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.createTrail(parkCode, body, this.actor(req));
  }

  @Patch('trails/:id')
  updateTrail(
    @Param('parkCode') parkCode: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateTrailDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateTrail(parkCode, id, body, this.actor(req));
  }

  @Delete('trails/:id')
  @ApiOperation({ summary: 'Delete a hand-made trail, or switch off a synced one' })
  removeTrail(
    @Param('parkCode') parkCode: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.removeTrail(parkCode, id, this.actor(req));
  }

  // Alerts --------------------------------------------------------------------

  @Get('alerts')
  listAlerts(@Param('parkCode') parkCode: string) {
    return this.svc.listAlerts(parkCode);
  }

  @Post('alerts')
  @ApiOperation({ summary: 'Post a park alert or closure notice' })
  createAlert(
    @Param('parkCode') parkCode: string,
    @Body() body: AlertDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.createAlert(parkCode, body, this.actor(req));
  }

  @Patch('alerts/:id')
  updateAlert(
    @Param('parkCode') parkCode: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAlertDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateAlert(parkCode, id, body, this.actor(req));
  }

  @Delete('alerts/:id')
  removeAlert(
    @Param('parkCode') parkCode: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.removeAlert(parkCode, id, this.actor(req));
  }
}
