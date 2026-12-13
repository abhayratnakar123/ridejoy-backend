import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiConsumes,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { BusinessHostService } from './business-host.service';
import { SubmitBusinessHostDto } from './dto/submit-business-host.dto';
import { BusinessHostResponseDto } from './dto/business-host-response.dto';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

interface RequestWithUser extends Request {
  user: {
    id: string;
  };
  ip?: string;
  headers: any;
}

@ApiTags('Business Host')
@Controller('business-host')
export class BusinessHostController {
  constructor(private readonly businessHostService: BusinessHostService) {}

  @Post('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Submit business host profile' })
  @ApiResponse({
    status: 201,
    description: 'Business profile submitted successfully',
    type: BusinessHostResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 409, description: 'Business profile already exists' })
  async submitBusinessProfile(
    @Body() dto: SubmitBusinessHostDto,
    @Req() req: RequestWithUser,
  ): Promise<BusinessHostResponseDto> {
    return this.businessHostService.submitBusinessProfile(
      req.user.id,
      dto,
      req.ip,
      req.headers['user-agent'] as string,
    );
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Get business host profile' })
  @ApiResponse({
    status: 200,
    description: 'Business profile retrieved',
    type: BusinessHostResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getBusinessProfile(
    @CurrentUser('id') userId: string,
  ): Promise<BusinessHostResponseDto> {
    const profile: BusinessHostResponseDto | null =
      await this.businessHostService.getBusinessProfile(userId);
    if (!profile) {
      return {
        id: '',
        userId: '',
        businessName: '',
        businessPhone: '',
        businessEmail: '',
        businessAddress: {
          street1: '',
          street2: '',
          city: '',
          state: '',
          zipcode: '',
        },
        representativeName: '',
        representativeTitle: '',
        representativeEmail: '',
        representativePhone: '',
        businessLicenseNumber: '',
        businessLicenseExpiry: '',
        businessDocumentUploadedAt: '',
        termsAcceptedAt: '',
        termsVersion: '',
        privacyAcceptedAt: '',
        privacyVersion: '',
        hostAgreementAcceptedAt: '',
        hostAgreementVersion: '',
        businessProfileCompletedAt: '',
        formAnswers: null,
        createdAt: '',
        updatedAt: '',
      };
    }
    return profile;
  }

  // @Post('profile/document')
  // @UseGuards(JwtAuthGuard)
  // @ApiBearerAuth('bearer')
  // @UseInterceptors(FileInterceptor('file'))
  // @ApiConsumes('multipart/form-data')
  // @ApiOperation({ summary: 'Upload business documentation' })
  // @ApiResponse({
  //   status: 201,
  //   description: 'Document uploaded successfully',
  //   schema: {
  //     type: 'object',
  //     properties: {
  //       documentUrl: { type: 'string' },
  //     },
  //   },
  // })
  // @ApiResponse({ status: 400, description: 'Validation error' })
  // @ApiResponse({ status: 401, description: 'Unauthorized' })
  // @ApiResponse({ status: 404, description: 'Business profile not found' })
  // async uploadBusinessDocument(
  //   @CurrentUser('id') userId: string,
  //   @UploadedFile() file: any,
  // ): Promise<{ documentUrl: string }> {
  //   return this.businessHostService.uploadBusinessDocument(
  //     userId,
  //     file.buffer,
  //     file.mimetype,
  //   );
  // }
}
