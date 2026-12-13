import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminHostsService } from './admin-hosts.service';
import { AdminPropertiesService } from './admin-properties.service';
import { AdminHostPhoneService } from './admin-host-phone.service';
import { HostCollectionsService } from '../../modules/host-collections/host-collections.service';
import { CreateHostCollectionDto } from '../../modules/host-collections/dto/host-collection.dto';
import {
  AdminUpdateHostProfileDto,
  ConfirmHostPhoneCodeDto,
  CreateHostDto,
  SendHostPhoneCodeDto,
  UpsertHostBusinessDto,
} from './dto/admin-hosts.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

// Shares the `admin/hosts` prefix with AdminHostProfileController, whose routes
// all start with the static `users/` segment, so the two never collide.
@ApiTags('Admin - Hosts')
@Controller('admin/hosts')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminHostsController {
  constructor(
    private readonly hosts: AdminHostsService,
    private readonly properties: AdminPropertiesService,
    private readonly phone: AdminHostPhoneService,
    private readonly collections: HostCollectionsService,
  ) {}

  @Post()
  @ApiOperation({
    summary: 'Create a host account (optionally emailing an invite)',
  })
  create(@Body() dto: CreateHostDto, @Req() req: AuthedRequest) {
    return this.hosts.create(dto, req.user, req.ip ?? null);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Host profile, business, verification and property counts',
  })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.hosts.detail(id);
  }

  @Get(':id/collections')
  @ApiOperation({
    summary: "The host's own named lists of their listings (read-only)",
  })
  hostCollections(@Param('id', ParseUUIDPipe) id: string) {
    return this.collections.list(id);
  }

  @Post(':id/collections')
  @ApiOperation({
    summary:
      "Create a named list of the host's listings for them (organizing only)",
  })
  createHostCollection(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateHostCollectionDto,
  ) {
    return this.collections.create(id, dto);
  }

  @Delete(':id/collections/:collectionId')
  @HttpCode(204)
  @ApiOperation({ summary: "Delete one of the host's collections" })
  async removeHostCollection(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('collectionId', ParseUUIDPipe) collectionId: string,
  ) {
    await this.collections.remove(id, collectionId);
  }

  @Patch(':id/profile')
  @ApiOperation({
    summary: 'Edit the host profile; grants the host role if missing',
  })
  updateProfile(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUpdateHostProfileDto,
    @Req() req: AuthedRequest,
  ) {
    return this.hosts.updateProfile(id, dto, req.user, req.ip ?? null);
  }

  @Put(':id/business')
  @ApiOperation({ summary: 'Create or replace the host business details' })
  upsertBusiness(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertHostBusinessDto,
    @Req() req: AuthedRequest,
  ) {
    return this.hosts.upsertBusiness(id, dto, req.user, req.ip ?? null);
  }

  @Post(':id/invite')
  @ApiOperation({ summary: 'Email the host a link to set their password' })
  invite(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.hosts.invite(id, req.user, req.ip ?? null);
  }

  @Post(':id/phone/send')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Text a verification code to a phone number for this host',
    description:
      'The host reads the code back to the admin, who confirms it with ' +
      '`POST :id/phone/confirm`. One send per 60s, five per hour. The code is ' +
      'echoed in the response outside production only.',
  })
  sendPhoneCode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendHostPhoneCodeDto,
    @Req() req: AuthedRequest,
  ) {
    return this.phone.send(id, dto.phone, req.user, req.ip ?? null);
  }

  @Post(':id/phone/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Confirm the code and save the number as the host's verified phone",
  })
  confirmPhoneCode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmHostPhoneCodeDto,
    @Req() req: AuthedRequest,
  ) {
    return this.phone.confirm(
      id,
      dto.phone,
      dto.code,
      req.user,
      req.ip ?? null,
    );
  }

  @Post(':id/properties')
  @ApiOperation({ summary: 'Start a draft property owned by this host' })
  createProperty(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.properties.createDraft(id, req.user, req.ip ?? null);
  }
}
