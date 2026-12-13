import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  EarlyAccessIntent,
  EarlyAccessSignup,
} from '../../early-access/entities/early-access-signup.entity';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface EarlyAccessSignupRow {
  id: string;
  name: string;
  email: string;
  intent: EarlyAccessIntent;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AdminEarlyAccessService {
  constructor(
    @InjectRepository(EarlyAccessSignup)
    private readonly repo: Repository<EarlyAccessSignup>,
  ) {}

  /**
   * Lists signups newest-first, keyset-paginated on `(created_at DESC, id DESC)`.
   * The opaque `cursor` is base64 of `<createdAt ISO>|<id>`; `next_cursor` is
   * null on the last page. Mirrors AdminContactService.list.
   */
  async list(
    intent?: string,
    cursor?: string,
    limit = 50,
    search?: string,
  ): Promise<{
    data: EarlyAccessSignupRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const validIntents: EarlyAccessIntent[] = ['traveler', 'host', 'both'];

    const qb = this.repo
      .createQueryBuilder('s')
      .orderBy('s.created_at', 'DESC')
      .addOrderBy('s.id', 'DESC')
      .take(limit + 1);

    if (intent && (validIntents as string[]).includes(intent)) {
      qb.where('s.intent = :intent', { intent });
    }

    const term = search?.trim();
    if (term) {
      qb.andWhere('(s.name ILIKE :term OR s.email ILIKE :term)', {
        term: `%${term}%`,
      });
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    const decoded = decodeCursor(cursor);
    if (decoded) {
      qb.andWhere(
        '(s.created_at, s.id) < (CAST(:ts AS timestamptz), CAST(:id AS uuid))',
        { ts: decoded.ts, id: decoded.id },
      );
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].createdAt, data[data.length - 1].id)
      : null;
    return { data, next_cursor, total };
  }
}
