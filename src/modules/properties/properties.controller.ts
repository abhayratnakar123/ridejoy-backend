import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
  ApiQuery,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { PropertiesService } from './properties.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { AddMediaDto } from './dto/add-media.dto';
import { UpdateCalendarDto } from './dto/update-calendar.dto';
import { PublishPropertyDto } from './dto/publish-property.dto';
import {
  PropertyListResponseDto,
  PropertyDetailResponseDto,
} from './dto/property-detail-response.dto';
import { ListingCompletionResponseDto } from './dto/listing-completion-response.dto';
import { ListingStatus } from './entities/property.entity';

class CreateDraftDto {
  @ApiPropertyOptional({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'Business ID to associate this property with',
  })
  @IsOptional()
  @IsUUID()
  businessId?: string;
}

@ApiTags('Host Listings')
@Controller('host/listings')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class PropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Post()
  @ApiOperation({ summary: 'Create empty draft listing' })
  @ApiResponse({
    status: 201,
    description: 'Draft listing created successfully',
    schema: {
      example: {
        success: true,
        data: {
          id: 'uuid',
          status: 'draft',
          currentStep: 1,
        },
      },
    },
  })
  @ApiBody({ type: CreateDraftDto })
  async createDraft(
    @CurrentUser('id') userId: string,
    @Body() body: CreateDraftDto,
  ): Promise<{
    success: boolean;
    data: { id: string; status: ListingStatus; currentStep: number };
  }> {
    const result = await this.propertiesService.createDraft(userId, body.businessId);
    return { success: true, data: result };
  }

  @Get()
  @ApiOperation({ summary: 'Get current user listings with pagination' })
  @ApiResponse({
    status: 200,
    description: 'Listings retrieved',
    schema: {
      example: {
        data: [],
        total: 0,
        page: 1,
        limit: 20,
      },
    },
  })
  @ApiQuery({ name: 'status', required: false, enum: ListingStatus })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async findAll(
    @CurrentUser('id') userId: string,
    @Query('status') status?: ListingStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<{
    data: PropertyListResponseDto[];
    total: number;
    page: number;
    limit: number;
  }> {
    const pageNum = page ? parseInt(page, 10) : 1;
    const limitNum = limit ? parseInt(limit, 10) : 20;
    return this.propertiesService.findAll(userId, status, pageNum, limitNum);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get one listing by owner with media and horse profile',
  })
  @ApiResponse({
    status: 200,
    description: 'Property retrieved',
    type: PropertyDetailResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async findOne(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ): Promise<PropertyDetailResponseDto> {
    return this.propertiesService.findOne(userId, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update/save listing draft (partial update)' })
  @ApiResponse({
    status: 200,
    description: 'Property updated successfully',
    type: PropertyDetailResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiBody({ type: UpdatePropertyDto })
  async update(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
  ): Promise<PropertyDetailResponseDto> {
    return this.propertiesService.update(userId, id, dto);
  }

  @Post(':id/media')
  @ApiOperation({ summary: 'Add uploaded media metadata' })
  @ApiResponse({
    status: 201,
    description: 'Media added successfully',
    type: PropertyDetailResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiBody({ type: AddMediaDto })
  async addMedia(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: AddMediaDto,
  ): Promise<PropertyDetailResponseDto> {
    return this.propertiesService.addMedia(userId, id, dto);
  }

  @Delete(':id/media/:mediaId')
  @ApiOperation({ summary: 'Delete media' })
  @ApiResponse({
    status: 200,
    description: 'Media deleted successfully',
    schema: { example: { success: true } },
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property or media not found' })
  async deleteMedia(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
  ): Promise<{ success: boolean }> {
    return this.propertiesService.deleteMedia(userId, id, mediaId);
  }

  @Get(':id/calendar')
  @ApiOperation({ summary: 'Get availability calendar' })
  async getCalendar(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ) {
    return this.propertiesService.getCalendar(userId, id);
  }

  @Patch(':id/calendar')
  @ApiOperation({ summary: 'Bulk update availability dates' })
  @ApiResponse({
    status: 200,
    description: 'Calendar updated successfully',
    schema: { example: { success: true } },
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiBody({ type: UpdateCalendarDto })
  async updateCalendar(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCalendarDto,
  ): Promise<{ success: boolean }> {
    return this.propertiesService.updateCalendar(userId, id, dto);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Validate and publish listing' })
  @ApiResponse({
    status: 200,
    description: 'Property published successfully',
    type: PropertyDetailResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Missing required fields' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiBody({ type: PublishPropertyDto })
  async publish(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: PublishPropertyDto,
  ): Promise<PropertyDetailResponseDto> {
    return this.propertiesService.publish(userId, id, dto);
  }

  @Get(':id/completion')
  @ApiOperation({ summary: 'Get listing completion percentage and status' })
  @ApiResponse({
    status: 200,
    description: 'Returns the completion score and missing fields',
    type: ListingCompletionResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async getCompletionScore(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ): Promise<ListingCompletionResponseDto> {
    return this.propertiesService.calculateCompletion(userId, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete listing' })
  @ApiResponse({
    status: 200,
    description: 'Property deleted successfully',
    schema: { example: { success: true } },
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async softDelete(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ): Promise<{ success: boolean }> {
    return this.propertiesService.softDelete(userId, id);
  }
}
