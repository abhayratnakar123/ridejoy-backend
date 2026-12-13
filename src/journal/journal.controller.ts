import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JournalService } from './journal.service';
import { AddJournalPhotoDto, UpdateJournalThemeDto } from './dto/journal.dto';

@ApiTags('Traveler — Travel journal')
@Controller('traveler/journal')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class TravelerJournalController {
  constructor(private readonly journal: JournalService) {}

  @Get()
  @ApiOperation({
    summary: 'My travel journal',
    description:
      'Every completed stay with my guest book note, the host’s note (sealed until both sign or 14 days after checkout), my trip photos and my journal colors.',
  })
  async get(@CurrentUser('id') userId: string) {
    return { success: true, data: await this.journal.travelerJournal(userId) };
  }

  @Put('theme')
  @ApiOperation({ summary: 'Set my journal colors (1–3)' })
  async theme(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateJournalThemeDto,
  ) {
    return {
      success: true,
      data: await this.journal.setTheme(userId, dto.colors),
    };
  }

  @Post('photos')
  @ApiOperation({
    summary: 'Add a trip photo to a stay in my journal (private)',
  })
  async addPhoto(
    @CurrentUser('id') userId: string,
    @Body() dto: AddJournalPhotoDto,
  ) {
    return { success: true, data: await this.journal.addPhoto(userId, dto) };
  }

  @Delete('photos/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a trip photo from my journal' })
  async removePhoto(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.journal.removePhoto(userId, id);
  }
}

@ApiTags('Host — Guest book')
@Controller('host/guest-book')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostGuestBookController {
  constructor(private readonly journal: JournalService) {}

  @Get()
  @ApiOperation({
    summary: 'My guest book',
    description:
      'Notes riders left after completed stays, newest first. A note stays sealed until you sign the rider’s travel journal, or 14 days after checkout.',
  })
  async get(@CurrentUser('id') hostId: string) {
    return { success: true, data: await this.journal.hostGuestBook(hostId) };
  }
}
