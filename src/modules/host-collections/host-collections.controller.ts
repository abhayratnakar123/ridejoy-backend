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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { HostCollectionsService } from './host-collections.service';
import {
  CreateHostCollectionDto,
  HostCollectionListingsDto,
  HostCollectionResponseDto,
  UpdateHostCollectionDto,
} from './dto/host-collection.dto';

@ApiTags('Host Collections')
@Controller('host/collections')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostCollectionsController {
  constructor(private readonly service: HostCollectionsService) {}

  @Get()
  @ApiOperation({
    summary: "The host's own named lists of their listings, in order",
  })
  @ApiResponse({ status: 200, type: [HostCollectionResponseDto] })
  list(
    @CurrentUser('id') userId: string,
  ): Promise<HostCollectionResponseDto[]> {
    return this.service.list(userId);
  }

  @Post()
  @ApiOperation({
    summary: 'Make a collection, optionally with listings in it',
  })
  @ApiResponse({ status: 201, type: HostCollectionResponseDto })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateHostCollectionDto,
  ): Promise<HostCollectionResponseDto> {
    return this.service.create(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Rename or reorder a collection' })
  update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHostCollectionDto,
  ): Promise<HostCollectionResponseDto> {
    return this.service.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete a collection (the listings themselves are untouched)',
  })
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.service.remove(userId, id);
  }

  @Post(':id/listings')
  @ApiOperation({ summary: 'Add listings to the end of a collection' })
  addListings(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HostCollectionListingsDto,
  ): Promise<HostCollectionResponseDto> {
    return this.service.addListings(userId, id, dto.propertyIds);
  }

  @Put(':id/listings')
  @ApiOperation({ summary: "Replace a collection's listings and their order" })
  setListings(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HostCollectionListingsDto,
  ): Promise<HostCollectionResponseDto> {
    return this.service.setListings(userId, id, dto.propertyIds);
  }

  @Delete(':id/listings/:propertyId')
  @ApiOperation({ summary: 'Take one listing out of a collection' })
  removeListing(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ): Promise<HostCollectionResponseDto> {
    return this.service.removeListing(userId, id, propertyId);
  }
}
