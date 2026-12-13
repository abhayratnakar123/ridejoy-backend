import { Repository } from 'typeorm';
import { ReelsService, decodeCursor, encodeCursor } from './reels.service';
import { StayMemory } from '../memories/entities/stay-memory.entity';

describe('reel cursors', () => {
  const memory = {
    id: '11111111-1111-4111-8111-111111111111',
    createdAt: new Date('2026-08-12T09:30:00.000Z'),
  };

  it('round-trips', () => {
    expect(decodeCursor(encodeCursor(memory))).toEqual({
      createdAt: '2026-08-12T09:30:00.000Z',
      id: memory.id,
    });
  });

  it('is opaque to the client', () => {
    // Clients must not parse or build these; the encoding is free to change.
    expect(encodeCursor(memory)).not.toContain(memory.id);
  });

  it('survives a uuid containing no separator ambiguity', () => {
    // Split on the FIRST '|' only — an ISO timestamp never contains one, but
    // splitting naively on every '|' would corrupt any id that did.
    const decoded = decodeCursor(
      Buffer.from('2026-08-12T09:30:00.000Z|a|b', 'utf8').toString('base64url'),
    );
    expect(decoded).toEqual({
      createdAt: '2026-08-12T09:30:00.000Z',
      id: 'a|b',
    });
  });

  // A stale cursor in a shipped client should restart the feed, not break the
  // screen with a 400.
  describe('returns null rather than throwing', () => {
    it.each([
      ['undefined', undefined],
      ['empty string', ''],
      ['not base64', '!!!!'],
      ['no separator', Buffer.from('nope', 'utf8').toString('base64url')],
      [
        'empty id',
        Buffer.from('2026-08-12T09:30:00.000Z|', 'utf8').toString('base64url'),
      ],
      ['empty date', Buffer.from('|some-id', 'utf8').toString('base64url')],
      [
        'unparseable date',
        Buffer.from('not-a-date|some-id', 'utf8').toString('base64url'),
      ],
    ])('for %s', (_label, raw) => {
      expect(decodeCursor(raw as string | undefined)).toBeNull();
    });
  });
});

describe('ReelsService.feed', () => {
  let qb: Record<string, jest.Mock>;
  let service: ReelsService;
  let likeFind: jest.Mock;
  let saveFind: jest.Mock;

  const row = (over: Partial<StayMemory> = {}): StayMemory =>
    ({
      id: 'm1',
      authorId: 'u1',
      propertyId: 'p1',
      caption: 'Sunrise',
      media: [{ url: 'v.mp4', type: 'video' }],
      likeCount: 3,
      status: 'published',
      hasVideo: true,
      createdAt: new Date('2026-08-12T09:00:00.000Z'),
      ...over,
    }) as StayMemory;

  const build = (rows: StayMemory[]) => {
    qb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(rows),
    };
    likeFind = jest.fn().mockResolvedValue([]);
    saveFind = jest.fn().mockResolvedValue([]);

    return new ReelsService(
      { createQueryBuilder: () => qb } as unknown as Repository<StayMemory>,
      { find: likeFind } as never,
      { find: saveFind } as never,
      {
        find: jest
          .fn()
          .mockResolvedValue([
            {
              id: 'u1',
              firstName: 'Ada',
              lastName: 'Lovelace',
              preferredName: '',
            },
          ]),
      } as never,
      {
        find: jest
          .fn()
          .mockResolvedValue([
            { id: 'p1', title: 'Cabin', city: 'Austin', state: 'TX' },
          ]),
      } as never,
      { track: jest.fn() } as never,
      {} as never,
      { create: jest.fn() } as never,
    );
  };

  it('only ever surfaces published reels that have a video', async () => {
    service = build([]);
    await service.feed(null);

    expect(qb.where).toHaveBeenCalledWith('m.status = :status', {
      status: 'published',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('m.hasVideo = true');
  });

  it('asks for one more row than the page size to detect a next page', async () => {
    service = build([]);
    await service.feed(null, 10);

    expect(qb.take).toHaveBeenCalledWith(11);
  });

  it('returns a cursor and trims the extra row when more exist', async () => {
    const rows = Array.from({ length: 3 }, (_, i) =>
      row({ id: `m${i}`, createdAt: new Date(Date.UTC(2026, 7, 12, 9, i)) }),
    );
    service = build(rows);

    const result = await service.feed(null, 2);

    expect(result.data).toHaveLength(2);
    expect(result.nextCursor).toBe(encodeCursor(rows[1]));
  });

  it('ends the feed with a null cursor', async () => {
    service = build([row()]);

    const result = await service.feed(null, 10);

    expect(result.data).toHaveLength(1);
    expect(result.nextCursor).toBeNull();
  });

  it('clamps the limit so a client cannot request the whole table', async () => {
    service = build([]);
    await service.feed(null, 5000);

    expect(qb.take).toHaveBeenCalledWith(31); // MAX_LIMIT + 1
  });

  it('applies the keyset predicate as a row-value comparison', async () => {
    service = build([]);
    const cursor = encodeCursor(row({ id: 'm9' }));

    await service.feed(null, 10, cursor);

    // The pair comparison is what keeps ties on identical timestamps stable.
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(m.createdAt, m.id) < (:cursorCreatedAt, :cursorId)',
      { cursorCreatedAt: '2026-08-12T09:00:00.000Z', cursorId: 'm9' },
    );
  });

  it('restarts the feed on a malformed cursor instead of failing', async () => {
    service = build([]);
    await service.feed(null, 10, 'garbage!!');

    expect(qb.andWhere).toHaveBeenCalledTimes(1); // only the hasVideo filter
  });

  it('never reports likes for an anonymous viewer', async () => {
    service = build([row()]);

    const result = await service.feed(null, 10);

    expect(result.data[0].viewerHasLiked).toBe(false);
    expect(likeFind).not.toHaveBeenCalled();
  });

  it('stamps viewerHasLiked for a signed-in viewer', async () => {
    service = build([row({ id: 'm1' })]);
    likeFind.mockResolvedValue([{ memoryId: 'm1' }]);

    const result = await service.feed('viewer-1', 10);

    expect(result.data[0].viewerHasLiked).toBe(true);
  });

  it('orders video before photos so the player leads with the clip', async () => {
    service = build([
      row({
        media: [
          { url: 'a.jpg', type: 'photo' },
          { url: 'b.mp4', type: 'video' },
        ],
      }),
    ]);

    const result = await service.feed(null, 10);

    expect(result.data[0].media.map((m) => m.type)).toEqual(['video', 'photo']);
  });

  // Regression guard: the author's preferred_name is an empty string for most
  // real users, so the reel must still show their real name.
  it('falls back to first/last when preferred name is blank', async () => {
    service = build([row()]);

    const result = await service.feed(null, 10);

    expect(result.data[0].author.name).toBe('Ada Lovelace');
  });

  it('attaches the property context', async () => {
    service = build([row()]);

    const result = await service.feed(null, 10);

    expect(result.data[0].property).toEqual({
      id: 'p1',
      title: 'Cabin',
      city: 'Austin',
      state: 'TX',
    });
  });

});
