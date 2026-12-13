import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

class SavedPlaceDto {
  @IsNumber() @Min(-90) @Max(90) latitude!: number;
  @IsNumber() @Min(-180) @Max(180) longitude!: number;
  @IsString() @MaxLength(120) label!: string;
}

/** The drive as the planner asked for it; the stops are worked out again on open. */
export class SaveTripDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @ValidateNested() @Type(() => SavedPlaceDto) from!: SavedPlaceDto;
  @ValidateNested() @Type(() => SavedPlaceDto) to!: SavedPlaceDto;
  @IsOptional() @IsISO8601({ strict: true }) date?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(40) horses?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(40) people?: number | null;
  @IsOptional() @IsInt() @Min(3) @Max(14) hoursPerDay?: number;
  @IsOptional() @IsBoolean() bigRig?: boolean;
  @IsOptional() @IsBoolean() pets?: boolean;
  @IsOptional() @IsString() @Matches(/^I-\d{1,3}$/) highway?: string | null;
  @IsOptional() @IsString() @MaxLength(500) text?: string;
}

interface RequestWithUser {
  user: { id: string };
}

interface Row {
  id: string;
  title: string;
  trip: SaveTripDto;
  created_at: Date;
  updated_at: Date;
}

const view = (r: Row) => ({
  id: r.id,
  title: r.title,
  trip: r.trip,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

@ApiTags('Traveler — Saved trips')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('traveler/saved-trips')
export class SavedTripsController {
  constructor(private readonly db: DataSource) {}

  @Get()
  @ApiOperation({ summary: "The rider's saved drives, newest first" })
  async list(@Request() req: RequestWithUser) {
    const rows: Row[] = await this.db.query(
      `SELECT id, title, trip, created_at, updated_at FROM saved_trips
        WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 50`,
      [req.user.id],
    );
    return rows.map(view);
  }

  @Post()
  @ApiOperation({ summary: 'Save a drive from the trip planner' })
  async save(@Request() req: RequestWithUser, @Body() dto: SaveTripDto) {
    const title = (
      dto.title?.trim() || `${dto.from.label} → ${dto.to.label}`
    ).slice(0, 200);
    const { title: _omit, ...trip } = dto;
    void _omit;
    const rows: Row[] = await this.db.query(
      `INSERT INTO saved_trips (user_id, title, trip) VALUES ($1, $2, $3)
       RETURNING id, title, trip, created_at, updated_at`,
      [req.user.id, title, JSON.stringify(trip)],
    );
    return view(rows[0]);
  }

  @Post(':id')
  @ApiOperation({ summary: 'Update a saved drive after changing it' })
  async update(
    @Request() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveTripDto,
  ) {
    const title = (
      dto.title?.trim() || `${dto.from.label} → ${dto.to.label}`
    ).slice(0, 200);
    const { title: _omit, ...trip } = dto;
    void _omit;
    const rows: Row[] = await this.db.query(
      `UPDATE saved_trips SET title = $3, trip = $4, updated_at = now()
        WHERE id = $2 AND user_id = $1
       RETURNING id, title, trip, created_at, updated_at`,
      [req.user.id, id, title, JSON.stringify(trip)],
    );
    if (!rows[0]) throw new NotFoundException('Saved trip not found');
    return view(rows[0]);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a saved drive' })
  async remove(
    @Request() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.db.query(
      `DELETE FROM saved_trips WHERE id = $2 AND user_id = $1`,
      [req.user.id, id],
    );
    return { removed: true };
  }
}
