import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { FormsService } from './forms.service';
import { CreateFormDto } from './dto/create-form.dto';
import { UpdateFormDto } from './dto/update-form.dto';
import { UpdateFormFieldDto } from './dto/update-field.dto';
import { ReorderStepsDto } from './dto/reorder-steps.dto';
import { CreateFormFieldDto } from './dto/form-field.dto';
import { AddOptionDto } from './dto/add-option.dto';
import { AdminGuard } from '../../admin/auth/admin.guard';

// AdminGuard (admin-jwt), not JwtAuthGuard: the user-JWT guard waves every
// /api/v1/admin/* path through, so under it anyone could edit or publish the
// onboarding form.
@ApiTags('Admin - Forms')
@Controller('admin/forms')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminFormsController {
  constructor(private readonly formsService: FormsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new form' })
  async createForm(@Body() dto: CreateFormDto) {
    return this.formsService.createForm(dto);
  }

  @Post(':formId/steps')
  @ApiOperation({ summary: 'Add a step to a form' })
  async addStep(
    @Param('formId') formId: string,
    @Body()
    body: {
      title: string;
      description?: string;
      stepOrder?: number;
    },
  ) {
    return this.formsService.addStep(
      formId,
      body.title,
      body.description,
      body.stepOrder,
    );
  }

  @Post('steps/:stepId/fields')
  @ApiOperation({ summary: 'Add a field to a step' })
  async addField(
    @Param('stepId') stepId: string,
    @Body() dto: CreateFormFieldDto,
  ) {
    return this.formsService.addField(stepId, dto);
  }

  @Patch(':formId/publish')
  @ApiOperation({ summary: 'Publish a form' })
  async publishForm(@Param('formId') formId: string) {
    return this.formsService.publishForm(formId);
  }

  @Patch(':formId')
  @ApiOperation({ summary: 'Update a form' })
  async updateForm(
    @Param('formId') formId: string,
    @Body() dto: UpdateFormDto,
  ) {
    return this.formsService.updateForm(formId, dto);
  }

  @Delete('fields/:fieldId')
  @ApiOperation({ summary: 'Delete a field' })
  async deleteField(@Param('fieldId') fieldId: string) {
    return this.formsService.deleteField(fieldId);
  }

  @Patch('steps/:stepId')
  @ApiOperation({ summary: 'Update a step' })
  async updateStep(
    @Param('stepId') stepId: string,
    @Body() dto: { title?: string; description?: string; stepOrder?: number },
  ) {
    return this.formsService.updateStep(stepId, dto);
  }

  @Delete('steps/:stepId')
  @ApiOperation({ summary: 'Delete a step' })
  async deleteStep(@Param('stepId') stepId: string) {
    return this.formsService.deleteStep(stepId);
  }

  @Patch(':formId/reorder')
  @ApiOperation({ summary: 'Reorder steps in a form' })
  async reorderSteps(
    @Param('formId') formId: string,
    @Body() dto: ReorderStepsDto,
  ) {
    return this.formsService.reorderSteps(formId, dto);
  }

  @Post('fields/:fieldId/add-option')
  @ApiOperation({
    summary: 'Add a user-contributed option to a field (persists to form)',
  })
  async addOptionToField(
    @Param('fieldId') fieldId: string,
    @Body() dto: AddOptionDto,
  ) {
    return this.formsService.addOptionToField(fieldId, dto);
  }

  @Patch('fields/:fieldId')
  @ApiOperation({ summary: 'Update a field' })
  async updateField(
    @Param('fieldId') fieldId: string,
    @Body() dto: UpdateFormFieldDto,
  ) {
    return this.formsService.updateField(fieldId, dto);
  }

  @Post(':formId/validate-answers')
  @ApiOperation({
    summary:
      'Validate form answers without saving — runs required-field + visibleIf checks',
  })
  async validateFormAnswers(
    @Param('formId') formId: string,
    @Body() body: { answers: Record<string, any> },
  ) {
    return this.formsService.validateFormAnswers(formId, body.answers ?? {});
  }

  @Get()
  @ApiOperation({ summary: 'Get all forms' })
  async getAllForms() {
    return this.formsService.getAllForms();
  }

  @Get(':formId')
  @ApiOperation({ summary: 'Get a form by ID' })
  async getFormById(@Param('formId') formId: string) {
    return this.formsService.getFormById(formId);
  }
}
