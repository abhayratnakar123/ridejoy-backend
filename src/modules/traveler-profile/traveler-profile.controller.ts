import {
  Put,
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  ParseUUIDPipe,
  Request,
  UseGuards,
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
import { TravelerProfileService } from './traveler-profile.service';
import { SubmitTravelerProfileDto } from './dto/submit-traveler-profile.dto';
import { UpdateTravelerProfileDto } from './dto/update-traveler-profile.dto';
import { TravelerProfileResponseDto, PublicTravelerProfileDto, TravelerOnboardingStatusDto } from './dto/traveler-profile-response.dto';
import { HorseDetailResponseDto } from './dto/horse-detail-response.dto';
import { ReplaceSavedHorsesDto } from './dto/saved-horses.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { fileTypeFromBuffer } from 'file-type';

interface RequestWithUser extends Request {
  user: { id: string };
  ip?: string;
  headers: any;
}

@ApiTags('Traveler Profile')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('travelers')
export class TravelerProfileController {
  constructor(private readonly travelerProfileService: TravelerProfileService) {}

  @Post('profile')
  @ApiOperation({ summary: 'Submit traveler profile (basic info, address, emergency contacts, agreements)' })
  @ApiResponse({ status: 201, type: TravelerProfileResponseDto })
  async submitProfile(
    @Request() req: RequestWithUser,
    @Body() dto: SubmitTravelerProfileDto,
  ): Promise<TravelerProfileResponseDto> {
    return this.travelerProfileService.submitProfile(
      req.user.id,
      dto,
      req.ip,
      req.headers['user-agent'] as string,
    );
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update traveler profile (partial update)' })
  @ApiResponse({ status: 200, type: TravelerProfileResponseDto })
  async updateProfile(
    @Request() req: RequestWithUser,
    @Body() dto: UpdateTravelerProfileDto,
  ): Promise<TravelerProfileResponseDto> {
    return this.travelerProfileService.updateProfile(req.user.id, dto);
  }

  @Get('profile/me')
  @ApiOperation({ summary: 'Get own traveler profile' })
  @ApiResponse({ status: 200, type: TravelerProfileResponseDto })
  async getProfile(@Request() req: RequestWithUser): Promise<TravelerProfileResponseDto> {
    return this.travelerProfileService.getProfile(req.user.id);
  }

  @Get('profile/onboarding-status')
  @ApiOperation({ summary: 'Get traveler onboarding progress' })
  @ApiResponse({ status: 200, type: TravelerOnboardingStatusDto })
  async getOnboardingStatus(@Request() req: RequestWithUser): Promise<TravelerOnboardingStatusDto> {
    return this.travelerProfileService.getOnboardingStatus(req.user.id);
  }

  @Get('horses')
  @ApiOperation({ summary: "The traveler's saved horses" })
  async getSavedHorses(@Request() req: RequestWithUser) {
    return this.travelerProfileService.getSavedHorses(req.user.id);
  }

  @Put('horses')
  @ApiOperation({
    summary: "Replace the traveler's saved horses",
    description:
      'Writes the list to the traveler profile and the onboarding form answer, so the app and the website agree. Send the whole list, with each horse keeping its id: bookings reference those ids.',
  })
  async replaceSavedHorses(@Request() req: RequestWithUser, @Body() dto: ReplaceSavedHorsesDto) {
    return this.travelerProfileService.replaceSavedHorses(req.user.id, dto.horses);
  }

  @Get('horses/:horseId')
  @ApiOperation({
    summary: 'Get a saved horse by id',
    description:
      'Resolves the horse behind the savedHorseId on a booking. Visible to the traveler who owns it, and to the host (or their accepted co-host) of a booking that selected it.',
  })
  @ApiResponse({ status: 200, type: HorseDetailResponseDto })
  @ApiResponse({ status: 404, description: 'Horse not found, or not visible to you' })
  async getHorse(
    @Request() req: RequestWithUser,
    @Param('horseId', ParseUUIDPipe) horseId: string,
  ): Promise<HorseDetailResponseDto> {
    return this.travelerProfileService.getHorseById(req.user.id, horseId);
  }

  @Get('profile/:id')
  @ApiOperation({ summary: 'Get public profile of a traveler by ID' })
  @ApiResponse({ status: 200, description: 'Public traveler profile', type: PublicTravelerProfileDto })
  @ApiResponse({ status: 404, description: 'Traveler not found' })
  async getPublicProfile(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PublicTravelerProfileDto> {
    return this.travelerProfileService.getPublicProfile(id);
  }

  @Post('profile/id-docs')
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
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        front: { type: 'string', format: 'binary' },
        back: { type: 'string', format: 'binary' },
        idNumber: { type: 'string' },
        idType: { type: 'string' },
      },
    },
  })
  @ApiOperation({ summary: 'Upload ID documents (front and back)' })
  async uploadIdDocs(
    @Request() req: RequestWithUser,
    @UploadedFiles() files: { front?: any[]; back?: any[] },
    @Body() body: { idNumber?: string; idType?: string },
  ) {
    const frontFile = files?.front?.[0];
    const backFile = files?.back?.[0];

    if (frontFile?.size > 5 * 1024 * 1024 || backFile?.size > 5 * 1024 * 1024) {
      throw new BadRequestException('File size exceeds 5MB limit');
    }

    const frontMime = frontFile?.buffer
      ? (await fileTypeFromBuffer(frontFile.buffer))?.mime ?? 'application/octet-stream'
      : 'application/octet-stream';
    const backMime = backFile?.buffer
      ? (await fileTypeFromBuffer(backFile.buffer))?.mime ?? 'application/octet-stream'
      : 'application/octet-stream';

    return this.travelerProfileService.uploadIdDocs(
      req.user.id,
      frontFile?.buffer ?? null,
      backFile?.buffer ?? null,
      frontMime,
      backMime,
      body?.idNumber,
      body?.idType,
    );
  }
}
