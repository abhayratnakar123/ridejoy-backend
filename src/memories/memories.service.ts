import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { StayMemory } from './entities/stay-memory.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { CreateMemoryDto } from './dto/create-memory.dto';
import { MemoryResponseDto } from './dto/memory-response.dto';

// Booking statuses that make a traveler eligible to post a memory.
const ELIGIBLE_STATUSES = ['confirmed', 'completed'];

@Injectable()
export class MemoriesService {
  constructor(
    @InjectRepository(StayMemory)
    private readonly memories: Repository<StayMemory>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  async create(
    travelerId: string,
    dto: CreateMemoryDto,
  ): Promise<MemoryResponseDto> {
    const property = await this.properties.findOne({
      where: { id: dto.propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property ${dto.propertyId} not found`);
    }
    if (property.ownerId === travelerId) {
      throw new BadRequestException(
        'You cannot post a memory for your own property',
      );
    }

    // Memories are per-booking: the traveler shares a specific stay, so the
    // booking must be theirs and for this property. Resolving by id (rather than
    // matching any eligible booking) is what lets a repeat guest post a separate
    // memory for each stay at the same property.
    const booking = await this.bookings.findOne({
      where: { id: dto.bookingId, travelerId, propertyId: dto.propertyId },
    });
    if (!booking) {
      throw new ForbiddenException(
        'You can only share a memory for a booking of yours for this property',
      );
    }
    if (!ELIGIBLE_STATUSES.includes(booking.status)) {
      throw new ForbiddenException(
        'You can share a memory only for a confirmed or completed stay',
      );
    }

    // One memory per stay — keyed on the booking, so a repeat guest can share a
    // memory for each separate stay at the same property.
    const existing = await this.memories.findOne({
      where: { authorId: travelerId, bookingId: booking.id },
    });
    if (existing) {
      throw new ConflictException(
        'You have already shared a memory for this stay',
      );
    }

    const memory = this.memories.create({
      authorId: travelerId,
      propertyId: dto.propertyId,
      bookingId: booking.id,
      caption: dto.caption ?? null,
      media: dto.media,
      // Drives the reels feed's partial index. Derived here so the column can
      // never disagree with `media`.
      hasVideo: dto.media.some((item) => item.type === 'video'),
      status: 'published',
      publishedAt: new Date(),
    });
    const saved = await this.memories.save(memory);

    const author = await this.users.findOne({ where: { id: travelerId } });
    return this.toResponse(saved, author);
  }

  async listForProperty(
    propertyId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    data: MemoryResponseDto[];
    page: number;
    limit: number;
    total: number;
  }> {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;

    const [rows, total] = await this.memories.findAndCount({
      where: { propertyId, status: 'published' },
      order: { createdAt: 'DESC' },
      skip,
      take,
    });

    const authorIds = [...new Set(rows.map((m) => m.authorId))];
    const authors = authorIds.length
      ? await this.users.find({ where: { id: In(authorIds) } })
      : [];
    const byId = new Map(authors.map((u) => [u.id, u]));

    return {
      data: rows.map((m) => this.toResponse(m, byId.get(m.authorId) ?? null)),
      page: Math.max(page, 1),
      limit: take,
      total,
    };
  }

  async listMine(travelerId: string): Promise<MemoryResponseDto[]> {
    const rows = await this.memories.find({
      where: { authorId: travelerId },
      order: { createdAt: 'DESC' },
    });
    const author = await this.users.findOne({ where: { id: travelerId } });
    return rows.map((m) => this.toResponse(m, author));
  }

  async remove(travelerId: string, id: string): Promise<void> {
    const memory = await this.memories.findOne({ where: { id } });
    if (!memory) throw new NotFoundException(`Memory ${id} not found`);
    if (memory.authorId !== travelerId) {
      throw new ForbiddenException('You can only delete your own memory');
    }
    await this.memories.delete({ id });
  }

  private toResponse(
    memory: StayMemory,
    author: User | null,
  ): MemoryResponseDto {
    const name = author
      ? [author.firstName, author.lastName].filter(Boolean).join(' ') || null
      : null;
    return {
      id: memory.id,
      propertyId: memory.propertyId,
      bookingId: memory.bookingId,
      caption: memory.caption,
      media: memory.media,
      likeCount: memory.likeCount,
      author: {
        id: memory.authorId,
        name,
        profilePhotoUrl: author?.profilePhotoUrl ?? null,
      },
      createdAt: memory.createdAt,
    };
  }
}
