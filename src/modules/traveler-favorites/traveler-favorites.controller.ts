import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
} from '@nestjs/swagger';
import { TravelerFavoritesService } from './traveler-favorites.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Traveler — Favorites')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('traveler/favorites')
export class TravelerFavoritesController {
  constructor(
    private readonly favoritesService: TravelerFavoritesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "Get authenticated traveler's favorite properties",
    description: "Returns all properties that have been favorited by the logged-in user, complete with their cover images and basic info.",
  })
  @ApiResponse({ status: 200, description: 'List of favorite properties' })
  async getFavorites(@CurrentUser('id') userId: string) {
    return this.favoritesService.getFavorites(userId);
  }

  @Post(':propertyId')
  @ApiOperation({
    summary: 'Mark a property as favorite (heart)',
    description: 'Bookmarks a property for the logged-in traveler.',
  })
  @ApiParam({ name: 'propertyId', type: String, description: 'ID of the property to favorite' })
  @ApiResponse({ status: 201, description: 'Property marked as favorite successfully' })
  @ApiResponse({ status: 404, description: 'Property not found or is inactive' })
  async addFavorite(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.favoritesService.addFavorite(userId, propertyId);
  }

  @Delete(':propertyId')
  @ApiOperation({
    summary: 'Remove a property from favorites (unheart)',
    description: 'Removes the bookmark for the logged-in traveler.',
  })
  @ApiParam({ name: 'propertyId', type: String, description: 'ID of the property to unfavorite' })
  @ApiResponse({ status: 200, description: 'Property removed from favorites successfully' })
  @ApiResponse({ status: 404, description: 'Favorite record not found' })
  async removeFavorite(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.favoritesService.removeFavorite(userId, propertyId);
  }
}
