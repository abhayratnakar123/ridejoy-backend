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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { UpdatePropertyDto } from '../../modules/properties/dto/update-property.dto';
import { UpdateCalendarDto } from '../../modules/properties/dto/update-calendar.dto';
import { AdminPropertiesService } from './admin-properties.service';
import {
  AdminPublishPropertyDto,
  AdminUnpublishPropertyDto,
  ListAdminPropertiesQueryDto,
} from './dto/admin-hosts.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin - Properties')
@Controller('admin/properties')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminPropertiesController {
  constructor(private readonly svc: AdminPropertiesService) {}

  @Get()
  @ApiOperation({
    summary: 'Properties across hosts, filterable by host and status',
  })
  list(@Query() q: ListAdminPropertiesQueryDto) {
    return this.svc.list(q);
  }

  // Declared before `:id` routes so the static path wins.
  @Post('uploads')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a listing photo or video; returns its URL' })
  upload(@UploadedFile() file: Express.Multer.File) {
    return this.svc.uploadMedia(file);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Property with listing state, host, verification and completion',
  })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Save draft changes (same payload as the host listing flow)',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.update(id, dto, req.user, req.ip ?? null);
  }

  @Get(':id/calendar')
  @ApiOperation({ summary: 'Availability calendar (as the host sees it)' })
  getCalendar(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getCalendar(id);
  }

  @Patch(':id/calendar')
  @ApiOperation({ summary: 'Update availability dates (same payload as the host flow)' })
  updateCalendar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCalendarDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateCalendar(id, dto, req.user, req.ip ?? null);
  }

  @Post(':id/publish')
  @ApiOperation({
    summary: 'Publish; a reason is required when the host is unverified',
  })
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminPublishPropertyDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.publish(id, dto, req.user, req.ip ?? null);
  }

  @Post(':id/unpublish')
  @ApiOperation({ summary: 'Take a published listing down' })
  async unpublish(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUnpublishPropertyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.unpublish(id, dto.reason, req.user, req.ip ?? null);
    return { ok: true };
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Delete a draft (published listings must be unpublished)',
  })
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.removeDraft(id, req.user, req.ip ?? null);
  }
}
