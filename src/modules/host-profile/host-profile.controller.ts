import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  HttpCode,
  HttpStatus,
  Body,
  Param,
  ParseUUIDPipe,
  Request,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { HostProfileService } from './host-profile.service';
import { SubmitHostProfileDto } from './dto/submit-host-profile.dto';
import { UpdateHostProfileDto } from './dto/update-host-profile.dto';
import {
  HostProfileResponseDto,
  PublicHostProfileDto,
} from './dto/host-profile-response.dto';
import { OnboardingStatusDto } from './dto/onboarding-status.dto';
import { UploadIdDocsResponseDto } from './dto/upload-id-docs-response.dto';
import {
  MessagingAvailabilityResponseDto,
  SetMessagingAvailabilityDto,
} from './dto/messaging-availability.dto';
import { fileTypeFromBuffer } from 'file-type';

interface RequestWithUser extends Request {
  user: {
    id: string;
  };
  ip?: string;
  headers: any;
}

@ApiTags('Host Profile')
@ApiBearerAuth('bearer')
@Controller('hosts')
export class HostProfileController {
  constructor(private readonly hostProfileService: HostProfileService) {}

  @Post('profile')
  @ApiOperation({ summary: 'Submit host profile' })
  @ApiResponse({
    status: 200,
    description: 'Host profile submitted successfully',
    type: HostProfileResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Not verified or age restriction' })
  async submitHostProfile(
    @Request() req: RequestWithUser,
    @Body() dto: SubmitHostProfileDto,
  ): Promise<HostProfileResponseDto> {
    return this.hostProfileService.submitHostProfile(
      req.user.id,
      dto,
      req.ip,
      req.headers['user-agent'] as string,
    );
  }

  @Get('profile/messaging-availability')
  @ApiOperation({
    summary: 'Get own "available to message today" setting',
    description:
      'Reads the switch shown in host settings. The mark lapses on its own once its day has passed, so this can report available again without the host doing anything.',
  })
  @ApiResponse({ status: 200, type: MessagingAvailabilityResponseDto })
  async getMessagingAvailability(
    @Request() req: RequestWithUser,
  ): Promise<MessagingAvailabilityResponseDto> {
    return this.hostProfileService.getMessagingAvailability(req.user.id);
  }

  @Patch('profile/messaging-availability')
  @ApiOperation({
    summary: 'Set whether you are available to message today',
    description:
      'Switching off hides you as available on your public profile and in chat for the day; it does not block messages from arriving. Switching back on clears the mark immediately.',
  })
  @ApiResponse({ status: 200, type: MessagingAvailabilityResponseDto })
  async setMessagingAvailability(
    @Request() req: RequestWithUser,
    @Body() dto: SetMessagingAvailabilityDto,
  ): Promise<MessagingAvailabilityResponseDto> {
    return this.hostProfileService.setMessagingAvailability(req.user.id, dto);
  }

  /*
   * `profile/me` MUST stay above `profile/:id`. Nest matches routes in
   * declaration order, so with `:id` declared first the literal "me" was
   * captured as an id, failed `ParseUUIDPipe`, and GET /hosts/profile/me
   * returned 400 to every caller.
   */
  @Get('profile/me')
  @ApiOperation({ summary: 'Get own host profile' })
  @ApiResponse({
    status: 200,
    description: 'Host profile retrieved successfully',
    type: HostProfileResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getHostProfile(
    @Request() req: RequestWithUser,
  ): Promise<HostProfileResponseDto> {
    return this.hostProfileService.getHostProfile(req.user.id);
  }

  @Public()
  @Get('profile/:id')
  @ApiOperation({ summary: 'Get public profile of a host by ID' })
  @ApiResponse({
    status: 200,
    description: 'Public host profile',
    type: PublicHostProfileDto,
  })
  @ApiResponse({ status: 404, description: 'Host not found' })
  async getPublicHostProfile(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PublicHostProfileDto> {
    return this.hostProfileService.getPublicHostProfile(id);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update host profile' })
  @ApiResponse({
    status: 200,
    description: 'Host profile updated successfully',
    type: HostProfileResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async updateHostProfile(
    @Request() req: RequestWithUser,
    @Body() dto: UpdateHostProfileDto,
  ): Promise<HostProfileResponseDto> {
    return this.hostProfileService.updateHostProfile(req.user.id, dto);
  }

  @Post('profile/id-docs')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'front', maxCount: 1 },
        { name: 'back', maxCount: 1 },
      ],
      {
        limits: {
          fileSize: 5 * 1024 * 1024,
        },
      },
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        front: {
          type: 'string',
          format: 'binary',
        },
        back: {
          type: 'string',
          format: 'binary',
        },
        idNumber: {
          type: 'string',
          description: 'ID document number (optional)',
        },
        idType: {
          type: 'string',
          description: 'ID document type (optional)',
        },
      },
      required: ['front', 'back'],
    },
  })
  @ApiOperation({ summary: 'Upload ID documents' })
  @ApiResponse({
    status: 200,
    description: 'ID documents uploaded successfully',
    type: UploadIdDocsResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid file' })
  // @ApiResponse({
  //   status: 403,
  //   description: 'Background check consent required',
  // })
  @ApiResponse({ status: 409, description: 'Profile not submitted' })
  async uploadIdDocs(
    @Request() req: RequestWithUser,
    @UploadedFiles()
    files: { front?: any[]; back?: any[] },
    @Body() body: { idNumber?: string; idType?: string },
  ): Promise<UploadIdDocsResponseDto> {
    // if (!files?.front || !files?.back) {
    //   throw new BadRequestException('Both front and back files are required');
    // }

    const frontFile = files?.front?.[0];
    const backFile = files?.back?.[0];

    if (frontFile?.size > 5 * 1024 * 1024 || backFile?.size > 5 * 1024 * 1024) {
      throw new BadRequestException('File size exceeds 5MB limit');
    }

    const frontFileType = frontFile?.buffer
      ? await fileTypeFromBuffer(frontFile.buffer)
      : null;
    const backFileType = backFile?.buffer
      ? await fileTypeFromBuffer(backFile.buffer)
      : null;

    return this.hostProfileService.uploadIdDocs(
      req.user.id,
      frontFile?.buffer ?? null,
      backFile?.buffer ?? null,
      frontFileType?.mime || 'application/octet-stream',
      backFileType?.mime || 'application/octet-stream',
      body?.idNumber,
      body?.idType,
    );
  }

  @Get('profile/id-docs/view-url')
  @ApiOperation({ summary: 'Get URLs for viewing uploaded ID documents' })
  @ApiResponse({
    status: 200,
    description: 'URLs returned successfully',
  })
  @ApiResponse({ status: 404, description: 'ID documents not uploaded' })
  async getIdDocsViewUrl(@Request() req: RequestWithUser): Promise<{
    frontViewUrl: string;
    backViewUrl: string;
  }> {
    return this.hostProfileService.getIdDocsViewUrl(req.user.id);
  }

  @Get('profile/onboarding-status')
  @ApiOperation({ summary: 'Get onboarding status' })
  @ApiResponse({
    status: 200,
    description: 'Onboarding status retrieved successfully',
    type: OnboardingStatusDto,
  })
  async getOnboardingStatus(
    @Request() req: RequestWithUser,
  ): Promise<OnboardingStatusDto> {
    return this.hostProfileService.getOnboardingStatus(req.user.id);
  }

  @Delete('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Permanently delete own account (409 while a booking, refund or payout is open)' })
  @ApiResponse({ status: 200, description: 'Account deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async deleteMyAccount(@Request() req: RequestWithUser) {
    await this.hostProfileService.deleteMyAccount(req.user.id);
    return { ok: true, message: 'Account deleted successfully' };
  }

  @Post('profile/checkr/retry')
  @ApiOperation({ summary: 'Retry Checkr background check' })
  @ApiResponse({
    status: 200,
    description: 'Checkr retry initiated successfully',
  })
  @ApiResponse({ status: 409, description: 'Checkr already active' })
  async retryCheckr(@Request() req: RequestWithUser): Promise<any> {
    return this.hostProfileService.retryCheckr(req.user.id);
  }
}
