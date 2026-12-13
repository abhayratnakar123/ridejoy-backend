import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac } from 'crypto';
import { IsNull, LessThan, MoreThan, Repository } from 'typeorm';
import { DeferredLink } from './deferred-link.entity';

/** A link must be claimed within this long of being opened. */
export const CLAIM_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Rows older than this are deleted. */
const KEEP_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class DeferredLinksService {
  constructor(
    @InjectRepository(DeferredLink)
    private readonly repo: Repository<DeferredLink>,
    private readonly config: ConfigService,
  ) {}

  hashIp(ip: string): string {
    const key = this.config.get<string>('ADMIN_JWT_SECRET') ?? 'deferred-links';
    return createHmac('sha256', key).update(ip.trim()).digest('hex');
  }

  async remember(
    ip: string,
    platform: 'ios' | 'android',
    path: string,
  ): Promise<void> {
    await this.repo.delete({
      createdAt: LessThan(new Date(Date.now() - KEEP_MS)),
    });
    await this.repo.save(
      this.repo.create({
        ipHash: this.hashIp(ip),
        platform,
        path,
        claimedAt: null,
      }),
    );
  }

  /** The most recent unclaimed link opened from this network on this platform, if any. */
  async claim(ip: string, platform: 'ios' | 'android'): Promise<string | null> {
    const row = await this.repo.findOne({
      where: {
        ipHash: this.hashIp(ip),
        platform,
        claimedAt: IsNull(),
        createdAt: MoreThan(new Date(Date.now() - CLAIM_WINDOW_MS)),
      },
      order: { createdAt: 'DESC' },
    });
    if (!row) return null;
    // Claim once: a second phone on the same Wi-Fi must not open it too.
    const { affected } = await this.repo.update(
      { id: row.id, claimedAt: IsNull() },
      { claimedAt: new Date() },
    );
    return affected ? row.path : null;
  }
}
