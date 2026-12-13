import {
  BadRequestException,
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
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminFairgroundsService } from './admin-fairgrounds.service';
import { FairgroundImportService } from './fairground-import.service';
import { FairgroundBulkEditService } from './fairground-bulk-edit.service';
import { MAX_BULK_EDIT_BYTES } from '../imports/bulk-edit';
import {
  AdminFairgroundsListQueryDto,
  ArenaDto,
  CreateFairgroundDto,
  EventDto,
  OsmImportDto,
  ReorderFairgroundPhotosDto,
  UpdateArenaDto,
  UpdateEventDto,
  UpdateFairgroundDto,
  UpdateFairgroundPhotoDto,
} from './dto/fairground.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

const actor = (req: AuthedRequest) => ({ adminUserId: req.user.sub, ipAddress: req.ip ?? null });

/**
 * Fairgrounds in the admin console. Static routes (`list`, `stats`, `import/…`, `bulk-edit…`)
 * are declared before the `:id` ones so they aren't read as ids.
 */
@ApiTags('Admin / Fairgrounds')
@ApiBearerAuth()
@Controller('admin/fairgrounds')
@UseGuards(AdminGuard)
export class AdminFairgroundsController {
  constructor(
    private readonly svc: AdminFairgroundsService,
    private readonly importer: FairgroundImportService,
    private readonly bulkEdit: FairgroundBulkEditService,
  ) {}

  @Get('list')
  list(@Query() q: AdminFairgroundsListQueryDto) {
    return this.svc.list(q);
  }

  @Get('stats')
  stats() {
    return this.svc.stats();
  }

  @Get('import/template')
  @ApiOperation({ summary: 'The fairgrounds spreadsheet template, base64-encoded' })
  importTemplate() {
    return this.importer.template();
  }

  @Post('import/spreadsheet')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Preview (default) or import fairgrounds from a spreadsheet',
    description: 'Send commit=true to save. publish=true makes imported fairgrounds with a map pin visible.',
  })
  importSpreadsheet(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { commit?: string; publish?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.importer.run(
      file,
      { commit: body?.commit === 'true', publish: body?.publish === 'true' },
      actor(req),
    );
  }

  @Get('bulk-edit/export')
  @ApiOperation({
    summary: 'Current fairgrounds as a bulk-edit spreadsheet, base64-encoded',
    description: 'Takes the list filters (q, state, status) so the export matches what the admin is looking at.',
  })
  bulkEditExport(@Query() q: AdminFairgroundsListQueryDto) {
    return this.bulkEdit.export(q);
  }

  @Post('bulk-edit')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BULK_EDIT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Preview (default) or apply an edited bulk-edit spreadsheet',
    description: 'Rows are matched by ID. Send commit=true to save the changes the preview listed.',
  })
  bulkEditApply(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { commit?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.bulkEdit.run(file, { commit: body?.commit === 'true' }, actor(req));
  }

  @Post('import/osm')
  @ApiOperation({ summary: 'Queue the OpenStreetMap import (all states, or the ones given)' })
  importFromOsm(@Body() body: OsmImportDto, @Req() req: AuthedRequest) {
    return this.svc.importFromOsm(body?.states, actor(req));
  }

  @Post()
  @ApiOperation({ summary: 'Add a fairground by hand (unpublished unless `published` is set)' })
  create(@Body() body: CreateFairgroundDto, @Req() req: AuthedRequest) {
    return this.svc.create(body, actor(req));
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getDetail(id);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateFairgroundDto, @Req() req: AuthedRequest) {
    return this.svc.update(id, body, actor(req));
  }

  @Post(':id/archive')
  archive(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.archive(id, actor(req));
  }

  @Post(':id/restore')
  restore(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.restore(id, actor(req));
  }

  // Photos -------------------------------------------------------------------

  @Post(':id/photos')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  uploadPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { credit?: string; caption?: string; altText?: string },
    @Req() req: AuthedRequest,
  ) {
    if (!file) throw new BadRequestException('file is required');
    return this.svc.uploadPhoto(id, file, body, actor(req));
  }

  // `photos/order` before `photos/:photoId`.
  @Patch(':id/photos/order')
  reorderPhotos(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReorderFairgroundPhotosDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.reorderPhotos(id, body.photoIds, actor(req));
  }

  @Patch(':id/photos/:photoId')
  updatePhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() body: UpdateFairgroundPhotoDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updatePhoto(id, photoId, body, actor(req));
  }

  @Delete(':id/photos/:photoId')
  deletePhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.deletePhoto(id, photoId, actor(req));
  }

  // Arenas -------------------------------------------------------------------

  @Post(':id/arenas')
  createArena(@Param('id', ParseUUIDPipe) id: string, @Body() body: ArenaDto, @Req() req: AuthedRequest) {
    return this.svc.createArena(id, body, actor(req));
  }

  @Patch(':id/arenas/:arenaId')
  updateArena(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('arenaId', ParseUUIDPipe) arenaId: string,
    @Body() body: UpdateArenaDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateArena(id, arenaId, body, actor(req));
  }

  @Delete(':id/arenas/:arenaId')
  deleteArena(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('arenaId', ParseUUIDPipe) arenaId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.deleteArena(id, arenaId, actor(req));
  }

  // Events -------------------------------------------------------------------

  @Post(':id/events')
  createEvent(@Param('id', ParseUUIDPipe) id: string, @Body() body: EventDto, @Req() req: AuthedRequest) {
    return this.svc.createEvent(id, body, actor(req));
  }

  @Patch(':id/events/:eventId')
  updateEvent(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: UpdateEventDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateEvent(id, eventId, body, actor(req));
  }

  @Delete(':id/events/:eventId')
  deleteEvent(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.deleteEvent(id, eventId, actor(req));
  }
}
