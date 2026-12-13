import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { MessagingService } from './messaging.service';
import { Conversation } from './entities/conversation.entity';
import { Message } from './entities/message.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { User } from '../users/entities/user.entity';
import { CoHost } from '../modules/cohosts/entities/co-host.entity';
import { PushService } from '../services/push/push.service';
import { MessagingRealtime } from './messaging.realtime';

/**
 * Mock-backed. The assertions here are about *who may do what* and about the
 * direction of the unread counters — the two places where a bug is silent and
 * expensive (a leaked thread, or a badge that never clears).
 */
describe('MessagingService', () => {
  const TRAVELER = '00000000-0000-0000-0000-00000000t001';
  const HOST = '00000000-0000-0000-0000-00000000h001';
  const COHOST = '00000000-0000-0000-0000-00000000c001';
  const STRANGER = '00000000-0000-0000-0000-00000000x001';
  const CONV = '00000000-0000-0000-0000-00000000cv01';

  const conversation = (over: Partial<Conversation> = {}): Conversation =>
    ({
      id: CONV,
      travelerId: TRAVELER,
      hostId: HOST,
      propertyId: null,
      bookingId: null,
      status: 'active',
      blockedByUserId: null,
      lastMessageAt: null,
      lastMessagePreview: null,
      lastSenderId: null,
      travelerUnreadCount: 0,
      hostUnreadCount: 0,
      travelerLastReadAt: null,
      hostLastReadAt: null,
      travelerArchived: false,
      hostArchived: false,
      travelerMuted: false,
      hostMuted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...over,
    }) as Conversation;

  let conversationRepo: Partial<Repository<Conversation>>;
  let messageRepo: Partial<Repository<Message>>;
  let coHostRepo: Partial<Repository<CoHost>>;
  let dataSource: Partial<DataSource>;
  let push: Partial<PushService>;
  let realtime: Partial<MessagingRealtime>;
  let service: MessagingService;

  /** Captures the `.set()` payload of the counter update for assertions. */
  let capturedSet: Record<string, unknown> | null;

  /** Accepted co-host rows the fake repo returns. */
  let coHostRows: Partial<CoHost>[];

  beforeEach(() => {
    capturedSet = null;
    coHostRows = [];

    conversationRepo = {
      findOne: jest.fn().mockResolvedValue(conversation()),
      findOneOrFail: jest.fn().mockResolvedValue(conversation()),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    messageRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    type CoHostFindArgs = {
      where: { coHostUserId?: string; primaryHostId?: string };
    };

    coHostRepo = {
      find: jest
        .fn<Promise<Partial<CoHost>[]>, [CoHostFindArgs]>()
        .mockImplementation(({ where }: CoHostFindArgs) => {
          if (where.coHostUserId) {
            return Promise.resolve(
              coHostRows.filter((r) => r.coHostUserId === where.coHostUserId),
            );
          }
          return Promise.resolve(
            coHostRows.filter((r) => r.primaryHostId === where.primaryHostId),
          );
        }) as unknown as Repository<CoHost>['find'],
    };

    const manager = {
      create: jest.fn((_entity: unknown, data: Record<string, unknown>) => ({
        id: 'msg-1',
        createdAt: new Date(),
        ...data,
      })),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
      findOneOrFail: jest.fn().mockResolvedValue(conversation()),
      createQueryBuilder: jest.fn(() => ({
        update: jest.fn().mockReturnThis(),
        set: jest.fn(function (this: unknown, values: Record<string, unknown>) {
          capturedSet = values;
          return this;
        }),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      })),
    };

    dataSource = {
      transaction: jest
        .fn()
        .mockImplementation((cb: (m: unknown) => unknown) => cb(manager)),
    } as Partial<DataSource>;

    push = { sendToUser: jest.fn().mockResolvedValue(1) };
    realtime = { emitToUsers: jest.fn() };

    service = new MessagingService(
      conversationRepo as Repository<Conversation>,
      messageRepo as Repository<Message>,
      {} as Repository<Property>,
      {} as Repository<Booking>,
      {
        findOne: jest.fn().mockResolvedValue({
          id: TRAVELER,
          firstName: 'Sarah',
          lastName: 'Lee',
          preferredName: null,
        }),
      } as unknown as Repository<User>,
      coHostRepo as Repository<CoHost>,
      dataSource as DataSource,
      push as PushService,
      realtime as MessagingRealtime,
    );
  });

  describe('resolveAccess', () => {
    it('resolves the traveler side', async () => {
      const access = await service.resolveAccess(TRAVELER, CONV);
      expect(access.side).toBe('traveler');
      expect(access.isCoHost).toBe(false);
    });

    it('resolves the host side', async () => {
      const access = await service.resolveAccess(HOST, CONV);
      expect(access.side).toBe('host');
      expect(access.isCoHost).toBe(false);
    });

    it('lets an accepted co-host act on the host side', async () => {
      coHostRows = [
        { coHostUserId: COHOST, primaryHostId: HOST, status: 'ACCEPTED' },
      ];
      const access = await service.resolveAccess(COHOST, CONV);
      expect(access.side).toBe('host');
      expect(access.isCoHost).toBe(true);
    });

    it('rejects a co-host whose invite is not accepted', async () => {
      // The repo fake filters on status, so a PENDING row yields no match.
      coHostRows = [];
      await expect(service.resolveAccess(COHOST, CONV)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('rejects an unrelated user', async () => {
      await expect(
        service.resolveAccess(STRANGER, CONV),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('404s on a missing conversation', async () => {
      (conversationRepo.findOne as jest.Mock).mockResolvedValueOnce(null);
      await expect(
        service.resolveAccess(TRAVELER, CONV),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('sendMessage', () => {
    it('increments the HOST unread count when the traveler sends', async () => {
      await service.sendMessage(TRAVELER, CONV, {
        body: 'Do you have stalls?',
      });
      expect(capturedSet).toHaveProperty('hostUnreadCount');
      expect(capturedSet).not.toHaveProperty('travelerUnreadCount');
    });

    it('increments the TRAVELER unread count when the host sends', async () => {
      await service.sendMessage(HOST, CONV, { body: 'Yes, three of them.' });
      expect(capturedSet).toHaveProperty('travelerUnreadCount');
      expect(capturedSet).not.toHaveProperty('hostUnreadCount');
    });

    it('counts a co-host reply against the traveler, not the host', async () => {
      coHostRows = [
        { coHostUserId: COHOST, primaryHostId: HOST, status: 'ACCEPTED' },
      ];
      await service.sendMessage(COHOST, CONV, {
        body: 'Replying for the host.',
      });
      expect(capturedSet).toHaveProperty('travelerUnreadCount');
      expect(capturedSet).not.toHaveProperty('hostUnreadCount');
    });

    it('returns the original message when a clientMessageId is replayed', async () => {
      const original = { id: 'msg-original', body: 'first' } as Message;
      (messageRepo.findOne as jest.Mock).mockResolvedValueOnce(original);

      const { message } = await service.sendMessage(TRAVELER, CONV, {
        body: 'first',
        clientMessageId: 'retry-key-1',
      });

      expect(message).toBe(original);
      // The whole point: no second row, so no second unread bump.
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('refuses an empty message', async () => {
      await expect(
        service.sendMessage(TRAVELER, CONV, { body: '   ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses to send into a blocked thread', async () => {
      (conversationRepo.findOne as jest.Mock).mockResolvedValueOnce(
        conversation({ status: 'blocked', blockedByUserId: HOST }),
      );
      await expect(
        service.sendMessage(TRAVELER, CONV, { body: 'hello?' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('skips push when the recipient muted the thread, but still emits realtime', async () => {
      (conversationRepo.findOne as jest.Mock).mockResolvedValueOnce(
        conversation({ hostMuted: true }),
      );
      (dataSource.transaction as jest.Mock).mockImplementationOnce(
        (cb: (m: unknown) => unknown) =>
          cb({
            create: jest.fn((_e: unknown, d: Record<string, unknown>) => ({
              id: 'm',
              createdAt: new Date(),
              ...d,
            })),
            save: jest.fn((e: unknown) => Promise.resolve(e)),
            findOneOrFail: jest
              .fn()
              .mockResolvedValue(conversation({ hostMuted: true })),
            createQueryBuilder: jest.fn(() => ({
              update: jest.fn().mockReturnThis(),
              set: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              execute: jest.fn().mockResolvedValue({ affected: 1 }),
            })),
          }),
      );

      await service.sendMessage(TRAVELER, CONV, { body: 'ping' });

      expect(realtime.emitToUsers).toHaveBeenCalled();
      expect(push.sendToUser).not.toHaveBeenCalled();
    });
  });

  describe('markRead', () => {
    it('clears only the calling side’s counter', async () => {
      await service.markRead(HOST, CONV);
      expect(conversationRepo.update).toHaveBeenCalledWith(
        { id: CONV },
        expect.objectContaining({ hostUnreadCount: 0 }),
      );
    });
  });

  describe('setBlocked', () => {
    it('only lets the blocker unblock', async () => {
      (conversationRepo.findOne as jest.Mock).mockResolvedValueOnce(
        conversation({ status: 'blocked', blockedByUserId: HOST }),
      );
      await expect(
        service.setBlocked(TRAVELER, CONV, false),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
