import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DataSource } from 'typeorm';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

export class CollectionDto {
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  /** Put this stay in the new collection straight away. */
  @IsOptional() @IsUUID() propertyId?: string;
}

class RenameDto {
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
}

interface Row {
  id: string;
  name: string;
  property_ids: string[] | null;
  cover_image: string | null;
}

/**
 * Collections under Favorites. Putting a stay in a collection also hearts it,
 * so every stay in a collection is in Favorites too.
 */
@ApiTags('Traveler — Favorites')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('traveler/favorite-collections')
export class FavoriteCollectionsController {
  constructor(private readonly db: DataSource) {}

  private async owned(userId: string, id: string): Promise<void> {
    const rows: unknown[] = await this.db.query(
      `SELECT 1 FROM favorite_collections WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    if (!rows.length) throw new NotFoundException('Collection not found');
  }

  private async heart(userId: string, propertyId: string): Promise<void> {
    await this.db.query(
      `INSERT INTO traveler_favorites (user_id, property_id) VALUES ($1, $2)
       ON CONFLICT (user_id, property_id) DO NOTHING`,
      [userId, propertyId],
    );
  }

  @Get()
  @ApiOperation({ summary: "The rider's collections, with the stays in each" })
  async list(@CurrentUser('id') userId: string) {
    const rows: Row[] = await this.db.query(
      `SELECT c.id, c.name,
              ARRAY_REMOVE(ARRAY_AGG(i.property_id ORDER BY i.added_at DESC), NULL) AS property_ids,
              (SELECT m.url FROM favorite_collection_items i2
                 JOIN property_media m ON m.property_id = i2.property_id AND m.media_type = 'photo'
                WHERE i2.collection_id = c.id
                ORDER BY i2.added_at DESC, m.is_cover DESC, m.display_order ASC LIMIT 1) AS cover_image
         FROM favorite_collections c
         LEFT JOIN favorite_collection_items i ON i.collection_id = c.id
        WHERE c.user_id = $1
        GROUP BY c.id
        ORDER BY c.created_at ASC`,
      [userId],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      propertyIds: r.property_ids ?? [],
      count: (r.property_ids ?? []).length,
      coverImage: r.cover_image,
    }));
  }

  @Post()
  @ApiOperation({ summary: 'Make a collection, optionally with a stay in it' })
  async create(@CurrentUser('id') userId: string, @Body() dto: CollectionDto) {
    const rows: Array<{ id: string; name: string }> = await this.db.query(
      `INSERT INTO favorite_collections (user_id, name) VALUES ($1, $2) RETURNING id, name`,
      [userId, dto.name.trim()],
    );
    const c = rows[0];
    if (dto.propertyId) await this.add(userId, c.id, dto.propertyId);
    return { id: c.id, name: c.name };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Rename a collection' })
  async rename(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenameDto,
  ) {
    await this.owned(userId, id);
    await this.db.query(
      `UPDATE favorite_collections SET name = $2 WHERE id = $1`,
      [id, dto.name.trim()],
    );
    return { id, name: dto.name.trim() };
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Delete a collection (the stays stay in Favorites)',
  })
  async remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.owned(userId, id);
    await this.db.query(`DELETE FROM favorite_collections WHERE id = $1`, [id]);
    return { removed: true };
  }

  @Post(':id/items/:propertyId')
  @ApiOperation({ summary: 'Put a stay in a collection (and in Favorites)' })
  async add(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.owned(userId, id);
    await this.heart(userId, propertyId);
    await this.db.query(
      `INSERT INTO favorite_collection_items (collection_id, property_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [id, propertyId],
    );
    return { added: true };
  }

  @Delete(':id/items/:propertyId')
  @ApiOperation({
    summary: 'Take a stay out of a collection (it stays in Favorites)',
  })
  async take(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.owned(userId, id);
    await this.db.query(
      `DELETE FROM favorite_collection_items WHERE collection_id = $1 AND property_id = $2`,
      [id, propertyId],
    );
    return { removed: true };
  }
}
