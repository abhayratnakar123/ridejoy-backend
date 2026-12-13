import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Request,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiResponse,
} from '@nestjs/swagger';
import { FormsService } from './forms.service';
import { AddOptionDto } from './dto/add-option.dto';
import { SaveSubmissionDto } from './dto/save-submission.dto';
import { UploadImageResponseDto } from './dto/upload-image-response.dto';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';

@ApiTags('Forms')
@Controller('forms')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class FormsController {
  private readonly logger = new Logger(FormsController.name);

  constructor(
    private readonly formsService: FormsService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  @Get('live/:profileType')
  @ApiOperation({ summary: 'Get published form for profile type' })
  async getLiveForm(@Param('profileType') profileType: string) {
    return this.formsService.getLiveForm(profileType);
  }

  @Post('submission/save')
  @ApiOperation({ summary: 'Save draft submission' })
  @ApiBody({ type: SaveSubmissionDto })
  async saveDraftSubmission(
    @Request() req: any,
    @Body() dto: SaveSubmissionDto,
  ) {
    return this.formsService.saveDraftSubmission(req.user.id, dto);
  }

  @Get('submission/me/:profileType')
  @ApiOperation({ summary: 'Get my saved submission for profile type' })
  async getMySubmission(
    @Request() req: any,
    @Param('profileType') profileType: string,
  ) {
    return this.formsService.getMySubmission(req.user.id, profileType);
  }

  @Get('progress/:profileType')
  @ApiOperation({ summary: 'Get form progress with old steps, current steps, and saved answers' })
  async getFormProgress(
    @Request() req: any,
    @Param('profileType') profileType: string,
  ) {
    return this.formsService.getFormWithProgress(req.user.id, profileType);
  }

  @Post('fields/:fieldId/add-option')
  @ApiOperation({ summary: 'Add a user-contributed option to a form field' })
  async addOptionToField(
    @Param('fieldId') fieldId: string,
    @Body() dto: AddOptionDto,
  ) {
    return this.formsService.addOptionToField(fieldId, dto);
  }

  @Post('submission/complete/:formId')
  @ApiOperation({ summary: 'Complete form submission' })
  async completeSubmission(
    @Request() req: any,
    @Param('formId') formId: string,
  ) {
    return this.formsService.completeSubmission(req.user.id, formId);
  }

  @Post('upload/single')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload a single file of any format or size' })
  @ApiResponse({
    status: 201,
    description: 'File uploaded successfully',
    type: UploadImageResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async uploadSingleImage(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<UploadImageResponseDto> {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    if (file.mimetype.startsWith('image/') && file.size > 10 * 1024 * 1024) {
      throw new BadRequestException(
        'Image size must be 10MB or less. For larger files please upload a video instead.',
      );
    }

    try {
      const result = await this.cloudinaryService.uploadImage(
        file.buffer,
        'ridejoy/forms',
        { resourceType: 'auto' },
      );
      return result;
    } catch (error: any) {
      this.logger.error(`Single upload error: ${error.message}`, error.stack);
      throw new BadRequestException(`Upload failed: ${error.message}`);
    }
  }

  @Post('upload/multiple')
  @UseInterceptors(FilesInterceptor('files', 20))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
        },
      },
      required: ['files'],
    },
  })
  @ApiOperation({ summary: 'Upload multiple files of any format or size' })
  @ApiResponse({
    status: 201,
    description: 'Files uploaded successfully',
    type: [UploadImageResponseDto],
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async uploadMultipleImages(
    @UploadedFiles() files: Express.Multer.File[],
  ): Promise<UploadImageResponseDto[]> {
    if (!files || files.length === 0) {
      throw new BadRequestException('At least one file is required');
    }

    for (const file of files) {
      if (file.mimetype.startsWith('image/') && file.size > 10 * 1024 * 1024) {
        throw new BadRequestException(
          `Image "${file.originalname}" exceeds the 10MB limit. For larger files please upload a video instead.`,
        );
      }
    }

    const fileBuffers = files.map((file) => file.buffer);

    try {
      const results = await this.cloudinaryService.uploadMultipleImages(
        fileBuffers,
        'ridejoy/forms',
        { resourceType: 'auto' },
      );

      return results;
    } catch (error: any) {
      this.logger.error(`Multiple upload error: ${error.message}`, error.stack);
      throw new BadRequestException(`Upload failed: ${error.message}`);
    }
  }
}
