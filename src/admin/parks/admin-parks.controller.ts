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
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminParksService, type AdminParksStatusFilter } from './admin-parks.service';
import { ParkImportService } from './park-import.service';
import { ParkBulkEditService } from './park-bulk-edit.service';
import { MAX_BULK_EDIT_BYTES } from '../imports/bulk-edit';
import {
  CreateParkDto,
  ReorderParkPhotosDto,
  UpdateParkDto,
  UpdateParkPhotoDto,
} from './dto/park.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

class AdminParksListQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsIn(['synced', 'issue', 'archived', 'locked', 'manual'])
  status?: AdminParksStatusFilter;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  limit?: number = 24;
}

class AdminPhotosAuditQueryDto {
  @IsOptional()
  @IsString()
  parkCode?: string;

  @IsOptional()
  @IsIn(['missing_credit', 'broken_url', 'approved'])
  category?: 'missing_credit' | 'broken_url' | 'approved';

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number = 50;
}

@ApiTags('Admin / Parks')
@Controller('admin/parks')
@UseGuards(AdminGuard)
export class AdminParksController {
  constructor(
    private readonly svc: AdminParksService,
    private readonly importer: ParkImportService,
    private readonly bulkEdit: ParkBulkEditService,
  ) {}

  @Get('sync-status')
  syncStatus() {
    return this.svc.syncStatus();
  }

  @Get('stats')
  stats() {
    return this.svc.stats();
  }

  @Get('list')
  list(@Query() q: AdminParksListQueryDto) {
    return this.svc.list(q);
  }

  @Post('sync/:jobName')
  triggerSync(@Param('jobName') jobName: string, @Req() req: AuthedRequest) {
    return this.svc.triggerSync(jobName, req.user.sub, req.ip ?? null);
  }

  @Get('photos/audit')
  photosAudit(@Query() q: AdminPhotosAuditQueryDto) {
    return this.svc.photosAudit(q);
  }

  @Post(':parkCode/irma-overlay')
  irmaUpload(
    @Param('parkCode') parkCode: string,
    @Body() body: { type: string; coordinates: unknown },
    @Req() req: AuthedRequest,
  ) {
    if (body.type !== 'MultiPolygon' || !Array.isArray(body.coordinates)) {
      throw new BadRequestException('Body must be a GeoJSON MultiPolygon');
    }
    return this.svc.irmaUpload(
      parkCode,
      body as { type: 'MultiPolygon'; coordinates: number[][][][] },
      req.user.sub,
      req.ip ?? null,
    );
  }

  @Get('search')
  search(@Query('q') q?: string) {
    return this.svc.search(q ?? '');
  }

  @Get('import/template')
  @ApiOperation({ summary: 'The parks spreadsheet template, base64-encoded' })
  importTemplate() {
    return this.importer.template();
  }

  @Post('import/spreadsheet')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Preview (default) or import parks from the template; commit=true saves' })
  importSpreadsheet(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { commit?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.importer.run(file, { commit: body?.commit === 'true' }, {
      adminUserId: req.user.sub,
      ipAddress: req.ip ?? null,
    });
  }

  @Get('bulk-edit/export')
  @ApiOperation({
    summary: 'Current parks as a bulk-edit spreadsheet, base64-encoded',
    description: 'Takes the list filters (q, status) so the export matches what the admin is looking at.',
  })
  bulkEditExport(@Query() q: AdminParksListQueryDto) {
    return this.bulkEdit.export(q);
  }

  @Post('bulk-edit')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BULK_EDIT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Preview (default) or apply an edited bulk-edit spreadsheet',
    description: 'Rows are matched by Park Code. Send commit=true to save the changes the preview listed.',
  })
  bulkEditApply(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { commit?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.bulkEdit.run(file, { commit: body?.commit === 'true' }, {
      adminUserId: req.user.sub,
      ipAddress: req.ip ?? null,
    });
  }

  @Post(':parkCode/photos')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload a cover photo for a park (state or federal)',
  })
  uploadPhoto(
    @Param('parkCode') parkCode: string,
    @UploadedFile() file: Express.Multer.File,
    @Body()
    body: {
      credit?: string;
      altText?: string;
      caption?: string;
      sortOrder?: string;
    },
    @Req() req: AuthedRequest,
  ) {
    if (!file) throw new BadRequestException('file is required');
    return this.svc.uploadPhoto(parkCode, file, {
      credit: body.credit,
      altText: body.altText,
      caption: body.caption,
      sortOrder: body.sortOrder ? parseInt(body.sortOrder, 10) : undefined,
      adminUserId: req.user.sub,
      ipAddress: req.ip ?? null,
    });
  }

  @Delete(':parkCode/photos/:photoId')
  @ApiOperation({ summary: 'Delete a park photo' })
  deletePhoto(
    @Param('parkCode') parkCode: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.deletePhoto(
      parkCode,
      photoId,
      req.user.sub,
      req.ip ?? null,
    );
  }

  // Static `photos/order` before `photos/:photoId`, so it isn't read as an id.
  @Patch(':parkCode/photos/order')
  @ApiOperation({ summary: 'Set photo order; the body lists every photo id once' })
  reorderPhotos(
    @Param('parkCode') parkCode: string,
    @Body() body: ReorderParkPhotosDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.reorderPhotos(parkCode, body.photoIds, req.user.sub, req.ip ?? null);
  }

  @Patch(':parkCode/photos/:photoId')
  @ApiOperation({ summary: 'Edit a photo credit, caption, alt text or order' })
  updatePhoto(
    @Param('parkCode') parkCode: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() body: UpdateParkPhotoDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updatePhoto(parkCode, photoId, body, req.user.sub, req.ip ?? null);
  }

  // Park-level routes take one free `:parkCode` segment, so they are declared
  // after every static route above (`stats`, `list`, `search`, …).

  @Post()
  @ApiOperation({ summary: 'Create a park by hand' })
  create(@Body() body: CreateParkDto, @Req() req: AuthedRequest) {
    return this.svc.create(body, req.user.sub, req.ip ?? null);
  }

  @Get(':parkCode')
  @ApiOperation({ summary: 'Everything the park editor needs, including archived parks' })
  detail(@Param('parkCode') parkCode: string) {
    return this.svc.getDetail(parkCode);
  }

  @Patch(':parkCode')
  @ApiOperation({
    summary: 'Edit a park. Editing NPS-synced fields locks it against the nightly sync.',
  })
  update(
    @Param('parkCode') parkCode: string,
    @Body() body: UpdateParkDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.update(parkCode, body, req.user.sub, req.ip ?? null);
  }

  @Post(':parkCode/archive')
  @ApiOperation({ summary: 'Archive (hide) a park; the sync will not revive it' })
  archive(@Param('parkCode') parkCode: string, @Req() req: AuthedRequest) {
    return this.svc.archive(parkCode, req.user.sub, req.ip ?? null);
  }

  @Post(':parkCode/restore')
  @ApiOperation({ summary: 'Restore an archived park' })
  restore(@Param('parkCode') parkCode: string, @Req() req: AuthedRequest) {
    return this.svc.restore(parkCode, req.user.sub, req.ip ?? null);
  }

  @Post(':parkCode/lock')
  @ApiOperation({ summary: 'Stop the nightly NPS sync from changing this park' })
  lock(@Param('parkCode') parkCode: string, @Req() req: AuthedRequest) {
    return this.svc.setLock(parkCode, true, req.user.sub, req.ip ?? null);
  }

  @Post(':parkCode/unlock')
  @ApiOperation({ summary: 'Let the nightly NPS sync update this park again' })
  unlock(@Param('parkCode') parkCode: string, @Req() req: AuthedRequest) {
    return this.svc.setLock(parkCode, false, req.user.sub, req.ip ?? null);
  }
}
