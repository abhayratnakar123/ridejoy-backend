import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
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
import { AdminQuestionnaireService } from './admin-questionnaire.service';
import {
  CompleteQuestionnaireDto,
  SaveQuestionnaireDto,
} from './dto/admin-questionnaire.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin - Hosts')
@Controller('admin/hosts/:id/questionnaire')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminQuestionnaireController {
  constructor(private readonly svc: AdminQuestionnaireService) {}

  @Get()
  @ApiOperation({
    summary: "The live onboarding form with the host's saved answers",
  })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Post('save')
  @ApiOperation({
    summary: 'Save answers for one or more CMS steps, as the host',
  })
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveQuestionnaireDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.save(id, dto, req.user, req.ip ?? null);
  }

  @Post('complete')
  @ApiOperation({
    summary:
      'Finish the questionnaire and map answers into the business profile',
  })
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteQuestionnaireDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.complete(id, dto.formId, req.user, req.ip ?? null);
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload a questionnaire photo or document; returns its URL',
  })
  upload(
    @Param('id', ParseUUIDPipe) _id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.svc.upload(file);
  }
}
