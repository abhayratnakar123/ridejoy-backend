import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { UpdateHostProfileDto } from '../../modules/host-profile/dto/update-host-profile.dto';
import { SubmitBusinessHostDto } from '../../modules/business-host/dto/submit-business-host.dto';
import { AdminHostOnboardingService } from './admin-host-onboarding.service';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

/**
 * The host's own profile steps, run by an admin for one host. Request bodies are
 * the host endpoints' DTOs, so the website sends the admin exactly what it sends
 * for the host.
 */
@ApiTags('Admin - Hosts')
@Controller('admin/hosts/:id/onboarding')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminHostOnboardingController {
  constructor(private readonly svc: AdminHostOnboardingService) {}

  @Get()
  @ApiOperation({
    summary:
      "The host's profile and business details, as their onboarding reads them",
  })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Save personal details or address, as the host' })
  updateProfile(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHostProfileDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.updateProfile(id, dto, req.user, req.ip ?? null);
  }

  @Post('business')
  @ApiOperation({ summary: 'Save business details, as the host' })
  submitBusiness(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitBusinessHostDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.submitBusiness(id, dto, req.user, req.ip ?? null);
  }

  @Post('id-docs')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'front', maxCount: 1 },
        { name: 'back', maxCount: 1 },
      ],
      { limits: { fileSize: 5 * 1024 * 1024 } },
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload ID documents, as the host' })
  uploadIdDocs(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles()
    files: { front?: Express.Multer.File[]; back?: Express.Multer.File[] },
    @Body() body: { idNumber?: string; idType?: string },
    @Req() req: AuthedRequest,
  ) {
    return this.svc.uploadIdDocs(
      id,
      files?.front?.[0],
      files?.back?.[0],
      body,
      req.user,
      req.ip ?? null,
    );
  }
}
