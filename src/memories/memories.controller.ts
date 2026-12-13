import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MemoriesService } from './memories.service';
import { CreateMemoryDto } from './dto/create-memory.dto';
import { MemoryResponseDto } from './dto/memory-response.dto';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

// ─── PUBLIC: PROPERTY MEMORIES FEED ──────────────────────────────────────────

@ApiTags('Memories')
@Controller('properties/:propertyId/memories')
export class PropertyMemoriesController {
  constructor(private readonly memories: MemoriesService) {}

  @Get()
  @ApiOperation({ summary: 'List published stay memories for a property' })
  @ApiParam({ name: 'propertyId', description: 'Property UUID' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, description: 'Paginated memories feed' })
  list(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.memories.listForProperty(
      propertyId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }
}

// ─── TRAVELER: CREATE / MY / DELETE ──────────────────────────────────────────

@ApiTags('Traveler — Memories')
@Controller('traveler/memories')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class TravelerMemoriesController {
  constructor(private readonly memories: MemoriesService) {}

  @Post()
  @ApiOperation({
    summary: 'Share a stay memory (photos/videos) for a property',
    description:
      'Upload your media to storage first, then post the URLs here. Requires a confirmed or completed booking for the property.',
  })
  @ApiResponse({ status: 201, type: MemoryResponseDto })
  @ApiResponse({ status: 403, description: 'No eligible booking' })
  async create(
    @CurrentUser('id') travelerId: string,
    @Body() dto: CreateMemoryDto,
  ): Promise<{ success: boolean; data: MemoryResponseDto }> {
    const data = await this.memories.create(travelerId, dto);
    return { success: true, data };
  }

  @Get('mine')
  @ApiOperation({ summary: 'List memories posted by the current traveler' })
  @ApiResponse({ status: 200, type: [MemoryResponseDto] })
  listMine(
    @CurrentUser('id') travelerId: string,
  ): Promise<MemoryResponseDto[]> {
    return this.memories.listMine(travelerId);
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete one of your own memories' })
  @ApiParam({ name: 'id', description: 'Memory UUID' })
  @ApiResponse({ status: 200, description: 'Deleted' })
  @ApiResponse({ status: 403, description: 'Not your memory' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async remove(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean }> {
    await this.memories.remove(travelerId, id);
    return { success: true };
  }
}
