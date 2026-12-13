import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  PlatformSettings,
  PLATFORM_SETTINGS_ID,
} from './entities/platform-settings.entity';
import { UpdateFeesDto } from './dto/update-fees.dto';

export interface PlatformFees {
  travelerServiceFeePercent: number;
  hostServiceFeePercent: number;
}

/**
 * Owns the singleton `platform_settings` row. Reads are cached in memory (the
 * settings change rarely but are read on every price quote / balance check);
 * the cache is refreshed whenever an admin updates the fees.
 */
@Injectable()
export class PlatformSettingsService {
  private readonly logger = new Logger(PlatformSettingsService.name);
  private cache: PlatformSettings | null = null;

  constructor(
    @InjectRepository(PlatformSettings)
    private readonly repo: Repository<PlatformSettings>,
  ) {}

  /**
   * Loads the singleton settings row, creating it with defaults if it somehow
   * doesn't exist yet (the migration seeds it, this is just defensive).
   */
  async getSettings(): Promise<PlatformSettings> {
    if (this.cache) return this.cache;

    let row = await this.repo.findOne({ where: { id: PLATFORM_SETTINGS_ID } });
    if (!row) {
      row = await this.repo.save(this.repo.create({ id: PLATFORM_SETTINGS_ID }));
      this.logger.warn('platform_settings row was missing — created with defaults');
    }
    this.cache = row;
    return row;
  }

  async getFees(): Promise<PlatformFees> {
    const s = await this.getSettings();
    return {
      travelerServiceFeePercent: s.travelerServiceFeePercent,
      hostServiceFeePercent: s.hostServiceFeePercent,
    };
  }

  /**
   * Applies the provided fee changes (only the fields present in the dto) and
   * refreshes the cache.
   */
  async updateFees(dto: UpdateFeesDto): Promise<PlatformFees> {
    const s = await this.getSettings();
    if (dto.travelerServiceFeePercent != null) {
      s.travelerServiceFeePercent = dto.travelerServiceFeePercent;
    }
    if (dto.hostServiceFeePercent != null) {
      s.hostServiceFeePercent = dto.hostServiceFeePercent;
    }
    const saved = await this.repo.save(s);
    this.cache = saved;
    return {
      travelerServiceFeePercent: saved.travelerServiceFeePercent,
      hostServiceFeePercent: saved.hostServiceFeePercent,
    };
  }
}
