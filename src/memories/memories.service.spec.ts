import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { MemoriesService } from './memories.service';
import { StayMemory } from './entities/stay-memory.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { CreateMemoryDto } from './dto/create-memory.dto';

/**
 * Covers the switch from one-memory-per-listing to one-per-booking. The point of
 * these tests is that a repeat guest at the same property gets a separate memory
 * per stay, and that the booking is resolved by id rather than "any eligible
 * booking" — the old behaviour silently attached the memory to whichever row
 * Postgres happened to return first.
 */
describe('MemoriesService.create — per-booking', () => {
  const TRAVELER = '00000000-0000-0000-0000-0000000000t1';
  const OWNER = '00000000-0000-0000-0000-0000000000h1';
  const PROPERTY = '00000000-0000-0000-0000-0000000000p1';
  const BOOKING_JUNE = '00000000-0000-0000-0000-0000000000b1';
  const BOOKING_AUG = '00000000-0000-0000-0000-0000000000b2';

  let memories: Partial<Repository<StayMemory>>;
  let bookings: Partial<Repository<Booking>>;
  let properties: Partial<Repository<Property>>;
  let users: Partial<Repository<User>>;
  let service: MemoriesService;

  /** Bookings the fake repo knows about, keyed by id. */
  let bookingRows: Record<string, Partial<Booking>>;
  /** Existing memories, matched on (authorId, bookingId). */
  let existingMemories: Partial<StayMemory>[];

  const dto = (bookingId: string): CreateMemoryDto => ({
    propertyId: PROPERTY,
    bookingId,
    media: [{ url: 'https://cdn.test/a.jpg', type: 'photo' }],
  });

  beforeEach(() => {
    bookingRows = {
      [BOOKING_JUNE]: {
        id: BOOKING_JUNE,
        travelerId: TRAVELER,
        propertyId: PROPERTY,
        status: 'completed',
      },
      [BOOKING_AUG]: {
        id: BOOKING_AUG,
        travelerId: TRAVELER,
        propertyId: PROPERTY,
        status: 'confirmed',
      },
    };
    existingMemories = [];

    properties = {
      findOne: jest.fn().mockResolvedValue({ id: PROPERTY, ownerId: OWNER }),
    };

    bookings = {
      findOne: jest
        .fn()
        .mockImplementation(
          ({
            where,
          }: {
            where: { id: string; travelerId: string; propertyId: string };
          }) => {
            const row = bookingRows[where.id];
            if (
              !row ||
              row.travelerId !== where.travelerId ||
              row.propertyId !== where.propertyId
            ) {
              return Promise.resolve(null);
            }
            return Promise.resolve(row);
          },
        ) as unknown as Repository<Booking>['findOne'],
    };

    memories = {
      findOne: jest
        .fn()
        .mockImplementation(
          ({ where }: { where: { authorId: string; bookingId: string } }) =>
            Promise.resolve(
              existingMemories.find(
                (m) =>
                  m.authorId === where.authorId &&
                  m.bookingId === where.bookingId,
              ) ?? null,
            ),
        ) as unknown as Repository<StayMemory>['findOne'],
      create: jest.fn((d: Partial<StayMemory>) => ({
        id: 'mem-1',
        createdAt: new Date(),
        ...d,
      })) as unknown as Repository<StayMemory>['create'],
      save: jest.fn((m: unknown) =>
        Promise.resolve(m),
      ) as unknown as Repository<StayMemory>['save'],
    };

    users = {
      findOne: jest.fn().mockResolvedValue({
        id: TRAVELER,
        firstName: 'Sam',
        lastName: 'Rider',
        profilePhotoUrl: null,
      }),
    };

    service = new MemoriesService(
      memories as Repository<StayMemory>,
      bookings as Repository<Booking>,
      properties as Repository<Property>,
      users as Repository<User>,
    );
  });

  it('attaches the memory to the booking that was asked for', async () => {
    const res = await service.create(TRAVELER, dto(BOOKING_AUG));
    expect(res.bookingId).toBe(BOOKING_AUG);
  });

  it('lets a repeat guest post one memory per stay at the same property', async () => {
    const june = await service.create(TRAVELER, dto(BOOKING_JUNE));
    existingMemories.push({
      authorId: TRAVELER,
      bookingId: BOOKING_JUNE,
    });

    const august = await service.create(TRAVELER, dto(BOOKING_AUG));

    expect(june.bookingId).toBe(BOOKING_JUNE);
    expect(august.bookingId).toBe(BOOKING_AUG);
  });

  it('rejects a second memory for the same stay', async () => {
    await service.create(TRAVELER, dto(BOOKING_JUNE));
    existingMemories.push({ authorId: TRAVELER, bookingId: BOOKING_JUNE });

    await expect(
      service.create(TRAVELER, dto(BOOKING_JUNE)),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects someone else's booking", async () => {
    bookingRows[BOOKING_JUNE].travelerId = 'someone-else';
    await expect(
      service.create(TRAVELER, dto(BOOKING_JUNE)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a booking that belongs to a different property', async () => {
    bookingRows[BOOKING_JUNE].propertyId = 'another-property';
    await expect(
      service.create(TRAVELER, dto(BOOKING_JUNE)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a stay that is not confirmed or completed', async () => {
    bookingRows[BOOKING_JUNE].status = 'cancelled';
    await expect(
      service.create(TRAVELER, dto(BOOKING_JUNE)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects the property owner posting about their own listing', async () => {
    (properties.findOne as jest.Mock).mockResolvedValueOnce({
      id: PROPERTY,
      ownerId: TRAVELER,
    });
    await expect(
      service.create(TRAVELER, dto(BOOKING_JUNE)),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('404s on an unknown property', async () => {
    (properties.findOne as jest.Mock).mockResolvedValueOnce(null);
    await expect(
      service.create(TRAVELER, dto(BOOKING_JUNE)),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
