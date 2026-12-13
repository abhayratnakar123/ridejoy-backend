import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  LessThan,
  Repository,
} from 'typeorm';
import {
  Conversation,
  ConversationStatus,
} from './entities/conversation.entity';
import {
  Message,
  MessageAttachmentType,
  MessageSenderSide,
  MessageType,
} from './entities/message.entity';
import {
  fileNameFromUrl,
  isAllowedAttachmentMimeType,
  isImageMimeType,
} from './message-attachments';
import { Property } from '../modules/properties/entities/property.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { resolveDisplayName } from '../utils/display-name.util';
import { User } from '../users/entities/user.entity';
import { CoHost } from '../modules/cohosts/entities/co-host.entity';
import { PushService } from '../services/push/push.service';
import { TwilioService } from '../services/twilio/twilio.service';
import {
  messagePushData,
  PushChannel,
  PushRole,
} from '../services/push/push-types';
import { MessagingRealtime } from './messaging.realtime';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateConversationDto } from './dto/create-conversation.dto';
import { SendMessageDto } from './dto/send-message.dto';
import {
  ListConversationsQueryDto,
  ListMessagesQueryDto,
} from './dto/list-messages.query.dto';
import { isAvailableToMessage } from '../utils/messaging-availability.util';

/** Resolved authorization for one user against one conversation. */
export interface ConversationAccess {
  conversation: Conversation;
  /** Which side the caller acts as. Co-hosts act as 'host'. */
  side: 'traveler' | 'host';
  /** True when the caller is a co-host replying for the host, not the host. */
  isCoHost: boolean;
}

const PREVIEW_MAX = 160;
/** The app's guideline for the push body; the stored preview stays longer. */
const PUSH_PREVIEW_MAX = 120;

@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    @InjectRepository(Conversation)
    private readonly conversationRepo: Repository<Conversation>,
    @InjectRepository(Message)
    private readonly messageRepo: Repository<Message>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(CoHost)
    private readonly coHostRepo: Repository<CoHost>,
    private readonly dataSource: DataSource,
    private readonly push: PushService,
    private readonly realtime: MessagingRealtime,
    // Last and optional so the positional `new MessagingService(...)` in the
    // existing spec keeps compiling; Nest always supplies it at runtime.
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly twilio?: TwilioService,
  ) {}

  // ─── Authorization ────────────────────────────────────────────────────────
  //
  // Authorization lives in the service, not in an HTTP guard, because the socket
  // gateway bypasses guards entirely. Keeping the check here means REST and
  // WebSocket traffic cannot diverge.

  /** Host ids this user may act on behalf of as an accepted co-host. */
  private async coHostedHostIds(userId: string): Promise<string[]> {
    const rows = await this.coHostRepo.find({
      where: { coHostUserId: userId, status: 'ACCEPTED' },
      select: ['primaryHostId'],
    });
    return [...new Set(rows.map((r) => r.primaryHostId))];
  }

  /** Accepted co-host user ids acting for a host. */
  private async coHostUserIdsFor(hostId: string): Promise<string[]> {
    const rows = await this.coHostRepo.find({
      where: { primaryHostId: hostId, status: 'ACCEPTED' },
      select: ['coHostUserId'],
    });
    return rows
      .map((r) => r.coHostUserId)
      .filter((id): id is string => Boolean(id));
  }

  /**
   * Resolves the caller's side of a conversation, or throws. Every read and
   * write path funnels through this.
   */
  async resolveAccess(
    userId: string,
    conversationId: string,
  ): Promise<ConversationAccess> {
    const conversation = await this.conversationRepo.findOne({
      where: { id: conversationId },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    if (conversation.travelerId === userId) {
      return { conversation, side: 'traveler', isCoHost: false };
    }
    if (conversation.hostId === userId) {
      return { conversation, side: 'host', isCoHost: false };
    }

    const hostIds = await this.coHostedHostIds(userId);
    if (hostIds.includes(conversation.hostId)) {
      return { conversation, side: 'host', isCoHost: true };
    }

    throw new ForbiddenException(
      'You are not a participant in this conversation',
    );
  }

  /** Every user id that should receive realtime/push for a conversation side. */
  private async recipientsForSide(
    conversation: Conversation,
    side: 'traveler' | 'host',
  ): Promise<string[]> {
    if (side === 'traveler') return [conversation.travelerId];
    const coHosts = await this.coHostUserIdsFor(conversation.hostId);
    return [conversation.hostId, ...coHosts];
  }

  // ─── Thread creation ──────────────────────────────────────────────────────

  /**
   * Get-or-create a thread. Pre-booking inquiries are allowed: a traveler may
   * open a thread against any *published* property. Everything else requires a
   * booking to exist, which keeps the surface from becoming an open DM system.
   */
  async getOrCreateConversation(
    userId: string,
    dto: CreateConversationDto,
  ): Promise<{ conversation: Conversation; message: Message | null }> {
    const { travelerId, hostId, propertyId, bookingId } =
      await this.resolveThreadTarget(userId, dto);

    if (travelerId === hostId) {
      throw new BadRequestException('You cannot message yourself');
    }

    const conversation = await this.findOrCreate(
      travelerId,
      hostId,
      propertyId,
      bookingId,
    );

    if (!dto.message?.trim()) {
      return { conversation, message: null };
    }

    const { message } = await this.sendMessage(userId, conversation.id, {
      body: dto.message,
      clientMessageId: dto.clientMessageId,
    });
    // Re-read so the caller sees the updated denormalized columns.
    const fresh = await this.conversationRepo.findOneOrFail({
      where: { id: conversation.id },
    });
    return { conversation: fresh, message };
  }

  /** Works out who the two parties are, and whether the caller may open it. */
  private async resolveThreadTarget(
    userId: string,
    dto: CreateConversationDto,
  ): Promise<{
    travelerId: string;
    hostId: string;
    propertyId: string | null;
    bookingId: string | null;
  }> {
    if (dto.bookingId) {
      const booking = await this.bookingRepo.findOne({
        where: { id: dto.bookingId },
      });
      if (!booking) throw new NotFoundException('Booking not found');
      if (!booking.hostId) {
        throw new BadRequestException('Booking has no host assigned');
      }

      const isTraveler = booking.travelerId === userId;
      const isHostSide =
        booking.hostId === userId ||
        (await this.coHostedHostIds(userId)).includes(booking.hostId);
      if (!isTraveler && !isHostSide) {
        throw new ForbiddenException('You are not part of this booking');
      }

      return {
        travelerId: booking.travelerId,
        hostId: booking.hostId,
        propertyId: booking.propertyId ?? dto.propertyId ?? null,
        bookingId: booking.id,
      };
    }

    if (dto.propertyId) {
      const property = await this.propertyRepo.findOne({
        where: { id: dto.propertyId },
      });
      if (!property) throw new NotFoundException('Property not found');
      if (property.status !== 'active') {
        throw new BadRequestException(
          'This property is not accepting inquiries',
        );
      }
      // Only travelers open property inquiries; a host messaging about their own
      // listing has no counterpart to address.
      return {
        travelerId: userId,
        hostId: property.ownerId,
        propertyId: property.id,
        bookingId: null,
      };
    }

    if (dto.hostId) {
      // No property context — require an existing relationship so this cannot be
      // used to cold-DM arbitrary users.
      const priorBooking = await this.bookingRepo.findOne({
        where: { travelerId: userId, hostId: dto.hostId },
      });
      if (!priorBooking) {
        throw new ForbiddenException(
          'Start the conversation from a listing or a booking',
        );
      }
      return {
        travelerId: userId,
        hostId: dto.hostId,
        propertyId: null,
        bookingId: priorBooking.id,
      };
    }

    throw new BadRequestException('Provide propertyId, bookingId, or hostId');
  }

  /**
   * Idempotent thread lookup, keyed on the *pair* — one conversation per
   * traveler ↔ host, whatever listing brought them together.
   *
   * A business host with five listings should see one chat per guest, not five
   * (see 1784900000000-OneConversationPerHost). `business_hosts.user_id` is
   * UNIQUE, so the host account already identifies the business; keying on it
   * needs no business column and does not split when a property has none.
   *
   * `propertyId` / `bookingId` are therefore context, not identity: they are
   * refreshed to whatever the traveler is currently asking about so the thread
   * header and its deep link follow the conversation.
   */
  private async findOrCreate(
    travelerId: string,
    hostId: string,
    propertyId: string | null,
    bookingId: string | null,
  ): Promise<Conversation> {
    const existing = await this.conversationRepo.findOne({
      where: { travelerId, hostId },
    });

    if (existing) {
      // Only ever move the context forward. A traveler opening chat from their
      // profile sends no property, and that must not wipe the listing the
      // thread is already about.
      const patch: Partial<Conversation> = {};
      if (propertyId && existing.propertyId !== propertyId) {
        patch.propertyId = propertyId;
      }
      if (bookingId && existing.bookingId !== bookingId) {
        patch.bookingId = bookingId;
      }
      if (Object.keys(patch).length > 0) {
        Object.assign(existing, patch);
        await this.conversationRepo.save(existing);
      }
      return existing;
    }

    try {
      return await this.conversationRepo.save(
        this.conversationRepo.create({
          travelerId,
          hostId,
          propertyId,
          bookingId,
          status: ConversationStatus.active,
        }),
      );
    } catch (err) {
      // Concurrent create — the unique index won the race, re-read it.
      const raced = await this.conversationRepo.findOne({
        where: { travelerId, hostId },
      });
      if (raced) return raced;
      throw err;
    }
  }

  // ─── Sending ──────────────────────────────────────────────────────────────

  /**
   * Appends a message and updates the thread's denormalized counters in one
   * transaction, so unread counts can never drift from the message table.
   */
  async sendMessage(
    userId: string,
    conversationId: string,
    dto: SendMessageDto,
  ): Promise<{ message: Message; conversation: Conversation }> {
    const body = dto.body?.trim();
    if (!body && !dto.attachmentUrl) {
      throw new BadRequestException('Message must have text or an attachment');
    }

    const access = await this.resolveAccess(userId, conversationId);
    if (access.conversation.status === ConversationStatus.blocked) {
      throw new ForbiddenException('This conversation is blocked');
    }

    // Idempotency: a retry with the same key returns the original message.
    if (dto.clientMessageId) {
      const dup = await this.messageRepo.findOne({
        where: { conversationId, clientMessageId: dto.clientMessageId },
      });
      if (dup) {
        return { message: dup, conversation: access.conversation };
      }
    }

    const senderSide: MessageSenderSide =
      access.side === 'traveler'
        ? MessageSenderSide.traveler
        : MessageSenderSide.host;
    const attachment = this.resolveAttachment(dto);

    const { message, conversation } = await this.dataSource.transaction(
      async (manager) => {
        const saved = await manager.save(
          manager.create(Message, {
            conversationId,
            senderId: userId,
            senderSide,
            type: attachment.type,
            body: body ?? null,
            attachmentUrl: dto.attachmentUrl ?? null,
            fileName: attachment.fileName,
            fileSize: attachment.fileSize,
            mimeType: attachment.mimeType,
            clientMessageId: dto.clientMessageId ?? null,
          }),
        );

        const updated = await this.bumpConversation(
          manager,
          conversationId,
          saved,
          access.side,
        );
        return { message: saved, conversation: updated };
      },
    );

    await this.fanOut(conversation, message, access);
    return { message, conversation };
  }

  /**
   * Updates the inbox columns and increments the *other* side's unread counter.
   * Runs inside the caller's transaction.
   */
  private async bumpConversation(
    manager: EntityManager,
    conversationId: string,
    message: Message,
    senderSide: 'traveler' | 'host' | null,
  ): Promise<Conversation> {
    const preview = this.previewFor(message);

    // The unread bump is a SQL-level increment, not a read-modify-write, so two
    // concurrent sends cannot clobber each other's count.
    const unread =
      senderSide === 'traveler'
        ? { hostUnreadCount: () => 'host_unread_count + 1' }
        : senderSide === 'host'
          ? { travelerUnreadCount: () => 'traveler_unread_count + 1' }
          : {
              // System message — unread for both sides.
              hostUnreadCount: () => 'host_unread_count + 1',
              travelerUnreadCount: () => 'traveler_unread_count + 1',
            };

    await manager
      .createQueryBuilder()
      .update(Conversation)
      .set({
        lastMessageAt: message.createdAt,
        lastMessagePreview: preview,
        lastSenderId: message.senderId,
        // A new message resurfaces the thread for whoever archived it.
        travelerArchived: false,
        hostArchived: false,
        ...unread,
      })
      .where('id = :id', { id: conversationId })
      .execute();

    return manager.findOneOrFail(Conversation, {
      where: { id: conversationId },
    });
  }

  /**
   * Works out what was attached and how to label it.
   *
   * The sender declares `attachmentType`; when it is missing we infer from the
   * mime type, and fall back to `image` so app builds that predate documents —
   * which send `attachmentUrl` alone — keep behaving exactly as they did.
   */
  private resolveAttachment(dto: SendMessageDto): {
    type: MessageType;
    fileName: string | null;
    fileSize: number | null;
    mimeType: string | null;
  } {
    if (!dto.attachmentUrl) {
      return {
        type: MessageType.text,
        fileName: null,
        fileSize: null,
        mimeType: null,
      };
    }

    /*
     * Re-checked here, not only in the DTO: the socket transport
     * (`message:send`) has no ValidationPipe, so the class-validator rules on
     * SendMessageDto never run for it.
     */
    if (dto.mimeType && !isAllowedAttachmentMimeType(dto.mimeType)) {
      throw new BadRequestException(
        `Unsupported attachment type: ${dto.mimeType}`,
      );
    }
    if (dto.attachmentType === MessageAttachmentType.file && !dto.mimeType) {
      throw new BadRequestException('mimeType is required for documents');
    }

    const declared =
      dto.attachmentType ??
      (dto.mimeType && !isImageMimeType(dto.mimeType)
        ? MessageAttachmentType.file
        : MessageAttachmentType.image);

    const givenName = dto.fileName?.trim();
    const isFile = declared === MessageAttachmentType.file;

    return {
      type: isFile ? MessageType.file : MessageType.image,
      // A document bubble is unusable without a label, so always land on one.
      fileName: isFile
        ? (givenName ?? fileNameFromUrl(dto.attachmentUrl) ?? 'Document')
        : (givenName ?? null),
      fileSize: dto.fileSize ?? null,
      mimeType: dto.mimeType ?? null,
    };
  }

  private previewFor(message: Message): string {
    if (message.type === MessageType.image) return '📷 Photo';
    if (message.type === MessageType.file) {
      return `📄 ${message.fileName ?? 'Document'}`.slice(0, PREVIEW_MAX);
    }
    const text = (message.body ?? '').replace(/\s+/g, ' ').trim();
    return text.length > PREVIEW_MAX
      ? `${text.slice(0, PREVIEW_MAX - 1)}…`
      : text;
  }

  /**
   * Realtime + push delivery. Best-effort by design — a failed notification must
   * never roll back a stored message.
   */
  private async fanOut(
    conversation: Conversation,
    message: Message,
    access: ConversationAccess | null,
    /** `push: false` delivers over the socket only — no notification. */
    opts: { push?: boolean } = {},
  ): Promise<void> {
    try {
      const senderSide = access?.side ?? null;
      const travelerIds = await this.recipientsForSide(
        conversation,
        'traveler',
      );
      const hostIds = await this.recipientsForSide(conversation, 'host');

      // Each recipient is tagged with *their* side of this conversation, not
      // their account roles: most users are both host and traveler, and the tag
      // is what tells the app which shell to open the thread in.
      const asHost = hostIds.map((id) => ({ id, role: PushRole.host }));
      const asTraveler = travelerIds.map((id) => ({
        id,
        role: PushRole.traveler,
      }));
      const recipients =
        senderSide === 'traveler'
          ? asHost
          : senderSide === 'host'
            ? asTraveler
            : [...asTraveler, ...asHost];

      // The sender's *other* devices need the message too, so they stay in sync.
      const socketTargets = recipients.map((r) => r.id);
      if (message.senderId) socketTargets.push(message.senderId);

      this.realtime.emitToUsers(socketTargets, 'message:new', {
        conversationId: conversation.id,
        message: this.toMessageDto(message),
        conversation: {
          id: conversation.id,
          lastMessageAt: conversation.lastMessageAt,
          lastMessagePreview: conversation.lastMessagePreview,
          travelerUnreadCount: conversation.travelerUnreadCount,
          hostUnreadCount: conversation.hostUnreadCount,
        },
      });

      if (opts.push === false) return;

      const muted =
        senderSide === 'traveler'
          ? conversation.hostMuted
          : senderSide === 'host'
            ? conversation.travelerMuted
            : false;
      if (muted) return;

      const senderName = message.senderId
        ? await this.displayName(message.senderId)
        : 'RideJoy';

      // The app renders the title as the other party's name, so send the name
      // alone — "New message from X" reads as a duplicate next to the body.
      const preview = this.previewFor(message) || 'Sent you a message';
      const body =
        preview.length > PUSH_PREVIEW_MAX
          ? `${preview.slice(0, PUSH_PREVIEW_MAX - 1)}…`
          : preview;

      await Promise.all([
        ...recipients.map(({ id, role }) =>
          this.push.sendToUser(id, {
            title:
              message.type === MessageType.system
                ? 'Booking update'
                : senderName,
            body,
            data: messagePushData(role, conversation.id, {
              messageId: message.id,
            }),
            channel: PushChannel.messages,
          }),
        ),
        // System messages are booking updates, which the booking flow already
        // texts on its own — only person-to-person chat gets an SMS here.
        ...(message.type === MessageType.system
          ? []
          : recipients.map(({ id }) =>
              this.smsNewMessage(id, senderName, body),
            )),
      ]);
    } catch (err) {
      this.logger.error(
        'Failed to deliver message notifications',
        err as Error,
      );
    }
  }

  /**
   * Text the recipient a short heads-up pointing them back to the app.
   * Best-effort: sendSms swallows Twilio errors, and a missing phone is a skip.
   */
  private async smsNewMessage(
    userId: string,
    senderName: string,
    preview: string,
  ): Promise<void> {
    if (!this.twilio) return;
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'phone'],
    });
    if (!user?.phone) return;
    await this.twilio.sendSms(
      user.phone,
      `RideJoy: New message from ${senderName}: "${preview}" Reply on the RideJoy app.`,
    );
  }

  private async displayName(userId: string): Promise<string> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'firstName', 'lastName', 'preferredName'],
    });
    return resolveDisplayName(user) ?? 'RideJoy';
  }

  // ─── Reading ──────────────────────────────────────────────────────────────

  /**
   * Tell everyone this person has a thread with that they just came online or
   * left, so the green dot changes without a refresh.
   */
  async announcePresence(userId: string, online: boolean): Promise<void> {
    try {
      const rows: Array<{ other: string }> = await this.conversationRepo.query(
        `SELECT DISTINCT CASE WHEN traveler_id = $1 THEN host_id ELSE traveler_id END AS other
           FROM conversations
          WHERE (traveler_id = $1 OR host_id = $1) AND last_message_at IS NOT NULL
          LIMIT 500`,
        [userId],
      );
      const to = rows.map((r) => r.other).filter(Boolean);
      if (to.length)
        this.realtime.emitToUsers(to, 'presence:update', { userId, online });
    } catch (e) {
      this.logger.warn(`presence fan-out failed: ${(e as Error).message}`);
    }
  }

  /** A website tab says "still here" (or goodbye). */
  async presenceBeat(
    userId: string,
    here: boolean,
  ): Promise<{ online: boolean }> {
    const changed = here
      ? this.realtime.heartbeat(userId)
      : this.realtime.goodbye(userId);
    if (changed) await this.announcePresence(userId, here);
    return { online: this.realtime.isOnline(userId) };
  }

  async listConversations(userId: string, query: ListConversationsQueryDto) {
    const role = query.role ?? 'traveler';
    const limit = query.limit ?? 20;

    const qb = this.conversationRepo
      .createQueryBuilder('c')
      .orderBy('c.lastMessageAt', 'DESC', 'NULLS LAST')
      .addOrderBy('c.createdAt', 'DESC')
      .take(limit + 1);

    if (role === 'traveler') {
      qb.where('c.travelerId = :userId', { userId });
      if (!query.includeArchived) qb.andWhere('c.travelerArchived = false');
    } else {
      const hostIds = [userId, ...(await this.coHostedHostIds(userId))];
      qb.where('c.hostId IN (:...hostIds)', { hostIds });
      if (!query.includeArchived) qb.andWhere('c.hostArchived = false');
    }

    // A thread someone opened but never wrote in isn't a conversation yet.
    qb.andWhere('c.lastMessageAt IS NOT NULL');

    if (query.before) {
      qb.andWhere('c.lastMessageAt < :before', { before: query.before });
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    const items = await this.hydrateConversations(page, role, userId);
    return {
      items,
      hasMore,
      nextCursor: hasMore
        ? (page[page.length - 1]?.lastMessageAt?.toISOString() ?? null)
        : null,
    };
  }

  async getConversation(userId: string, conversationId: string) {
    const access = await this.resolveAccess(userId, conversationId);
    const [item] = await this.hydrateConversations(
      [access.conversation],
      access.side,
      userId,
    );
    return { ...item, isCoHost: access.isCoHost };
  }

  /** Bulk-loads the other party and property for a page of threads (no N+1). */
  private async hydrateConversations(
    conversations: Conversation[],
    side: 'traveler' | 'host',
    userId: string,
  ) {
    if (conversations.length === 0) return [];

    const otherPartyIds = conversations.map((c) =>
      side === 'traveler' ? c.hostId : c.travelerId,
    );
    const propertyIds = conversations
      .map((c) => c.propertyId)
      .filter((id): id is string => Boolean(id));

    const [users, properties] = await Promise.all([
      this.userRepo.find({
        where: { id: In([...new Set(otherPartyIds)]) },
        select: [
          'id',
          'firstName',
          'lastName',
          'preferredName',
          'profilePhotoUrl',
          'messagingAvailable',
          'messagingAvailabilityDate',
        ],
      }),
      propertyIds.length > 0
        ? this.propertyRepo.find({
            where: { id: In([...new Set(propertyIds)]) },
            select: ['id', 'title', 'city', 'state'],
          })
        : Promise.resolve([] as Property[]),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const propertyMap = new Map(properties.map((p) => [p.id, p]));

    return conversations.map((c) => {
      const other = userMap.get(side === 'traveler' ? c.hostId : c.travelerId);
      const property = c.propertyId ? propertyMap.get(c.propertyId) : null;
      return {
        id: c.id,
        status: c.status,
        /**
         * Who blocked the thread, null unless status = blocked. Only the
         * blocker may unblock, so `blockedByMe` doubles as "show Unblock".
         */
        blockedByUserId: c.blockedByUserId,
        blockedByMe: c.blockedByUserId !== null && c.blockedByUserId === userId,
        role: side,
        otherParty: other
          ? {
              id: other.id,
              // `?? ''` only for the handful of users with no name on file at
              // all; the empty-string preferred_name case is handled inside
              // resolveDisplayName, which is what was breaking this.
              name: resolveDisplayName(other) ?? '',
              profilePhotoUrl: other.profilePhotoUrl ?? null,
              /**
               * Drives the availability dot in the thread header. Resolved
               * from the same rule as the host profile, so a host who has
               * switched off for the day reads the same on both surfaces.
               * It is an indicator only — messages still send and deliver.
               */
              availableToMessageToday: isAvailableToMessage(other),
              /** In RideJoy right now (the app open, or a website tab). */
              online: this.realtime.isOnline(other.id),
            }
          : null,
        property: property
          ? {
              id: property.id,
              title: property.title,
              city: property.city,
              state: property.state,
            }
          : null,
        bookingId: c.bookingId,
        lastMessageAt: c.lastMessageAt,
        lastMessagePreview: c.lastMessagePreview,
        lastSenderIsMe: c.lastSenderId === userId,
        unreadCount:
          side === 'traveler' ? c.travelerUnreadCount : c.hostUnreadCount,
        /** When the *other* side last read — drives the "Seen" indicator. */
        otherPartyLastReadAt:
          side === 'traveler' ? c.hostLastReadAt : c.travelerLastReadAt,
        muted: side === 'traveler' ? c.travelerMuted : c.hostMuted,
        archived: side === 'traveler' ? c.travelerArchived : c.hostArchived,
        createdAt: c.createdAt,
      };
    });
  }

  async listMessages(
    userId: string,
    conversationId: string,
    query: ListMessagesQueryDto,
  ) {
    await this.resolveAccess(userId, conversationId);
    const limit = query.limit ?? 30;

    const messages = await this.messageRepo.find({
      where: {
        conversationId,
        deletedAt: IsNull(),
        ...(query.before
          ? { createdAt: LessThan(new Date(query.before)) }
          : {}),
      },
      order: { createdAt: 'DESC' },
      take: limit + 1,
    });

    const hasMore = messages.length > limit;
    const page = hasMore ? messages.slice(0, limit) : messages;

    return {
      items: page.map((m) => this.toMessageDto(m)),
      hasMore,
      nextCursor: hasMore
        ? (page[page.length - 1]?.createdAt.toISOString() ?? null)
        : null,
    };
  }

  private toMessageDto(m: Message) {
    return {
      id: m.id,
      conversationId: m.conversationId,
      senderId: m.senderId,
      senderSide: m.senderSide,
      type: m.type,
      body: m.body,
      attachmentUrl: m.attachmentUrl,
      fileName: m.fileName,
      fileSize: m.fileSize,
      mimeType: m.mimeType,
      clientMessageId: m.clientMessageId,
      createdAt: m.createdAt,
    };
  }

  // ─── Read state ───────────────────────────────────────────────────────────

  async markRead(userId: string, conversationId: string) {
    const access = await this.resolveAccess(userId, conversationId);
    const now = new Date();

    await this.conversationRepo.update(
      { id: conversationId },
      access.side === 'traveler'
        ? { travelerUnreadCount: 0, travelerLastReadAt: now }
        : { hostUnreadCount: 0, hostLastReadAt: now },
    );

    // Caught up on the thread, so its "new message" inbox entry is read too.
    // Best-effort: a failure here must not fail marking the chat read.
    await this.notifications
      ?.markConversationRead(userId, conversationId)
      .catch((err) =>
        this.logger.error('Failed to clear chat notifications', err as Error),
      );

    // Tell the other side so their "Seen" indicator updates live, and the
    // reader's own other devices so their badge clears.
    const others = await this.recipientsForSide(
      access.conversation,
      access.side === 'traveler' ? 'host' : 'traveler',
    );
    const mine = await this.recipientsForSide(access.conversation, access.side);
    this.realtime.emitToUsers([...others, ...mine], 'conversation:read', {
      conversationId,
      side: access.side,
      readAt: now,
    });

    return { conversationId, unreadCount: 0, readAt: now };
  }

  /** Totals for the app's tab badge. */
  async unreadCount(userId: string) {
    const hostIds = [userId, ...(await this.coHostedHostIds(userId))];

    const travelerRow = await this.conversationRepo
      .createQueryBuilder('c')
      .select('COALESCE(SUM(c.traveler_unread_count), 0)', 'total')
      .where('c.travelerId = :userId', { userId })
      .andWhere('c.status != :blocked', { blocked: ConversationStatus.blocked })
      .getRawOne<{ total: string }>();

    const hostRow = await this.conversationRepo
      .createQueryBuilder('c')
      .select('COALESCE(SUM(c.host_unread_count), 0)', 'total')
      .where('c.hostId IN (:...hostIds)', { hostIds })
      .andWhere('c.status != :blocked', { blocked: ConversationStatus.blocked })
      .getRawOne<{ total: string }>();

    const traveler = Number(travelerRow?.total ?? 0);
    const host = Number(hostRow?.total ?? 0);
    return { traveler, host, total: traveler + host };
  }

  // ─── Thread management ────────────────────────────────────────────────────

  async setArchived(userId: string, conversationId: string, archived: boolean) {
    const access = await this.resolveAccess(userId, conversationId);
    await this.conversationRepo.update(
      { id: conversationId },
      access.side === 'traveler'
        ? { travelerArchived: archived }
        : { hostArchived: archived },
    );
    return { conversationId, archived };
  }

  async setMuted(userId: string, conversationId: string, muted: boolean) {
    const access = await this.resolveAccess(userId, conversationId);
    await this.conversationRepo.update(
      { id: conversationId },
      access.side === 'traveler'
        ? { travelerMuted: muted }
        : { hostMuted: muted },
    );
    return { conversationId, muted };
  }

  /**
   * Blocking freezes the thread for both parties. History stays readable — it is
   * evidence for a dispute — but no new messages are accepted.
   */
  async setBlocked(userId: string, conversationId: string, blocked: boolean) {
    const access = await this.resolveAccess(userId, conversationId);

    if (!blocked && access.conversation.blockedByUserId !== userId) {
      throw new ForbiddenException(
        'Only the user who blocked this conversation can unblock it',
      );
    }

    await this.conversationRepo.update(
      { id: conversationId },
      blocked
        ? { status: ConversationStatus.blocked, blockedByUserId: userId }
        : { status: ConversationStatus.active, blockedByUserId: null },
    );

    const all = [
      ...(await this.recipientsForSide(access.conversation, 'traveler')),
      ...(await this.recipientsForSide(access.conversation, 'host')),
    ];
    this.realtime.emitToUsers(all, 'conversation:status', {
      conversationId,
      status: blocked ? ConversationStatus.blocked : ConversationStatus.active,
    });

    return { conversationId, blocked };
  }

  async softDeleteMessage(userId: string, messageId: string) {
    const message = await this.messageRepo.findOne({
      where: { id: messageId },
    });
    if (!message) throw new NotFoundException('Message not found');
    if (message.senderId !== userId) {
      throw new ForbiddenException('You can only delete your own messages');
    }
    await this.messageRepo.update({ id: messageId }, { deletedAt: new Date() });

    const conversation = await this.conversationRepo.findOneOrFail({
      where: { id: message.conversationId },
    });
    const all = [
      ...(await this.recipientsForSide(conversation, 'traveler')),
      ...(await this.recipientsForSide(conversation, 'host')),
    ];
    this.realtime.emitToUsers(all, 'message:deleted', {
      conversationId: message.conversationId,
      messageId,
    });
    return { messageId, deleted: true };
  }

  // ─── System messages (called by BookingsService) ───────────────────────────

  /**
   * Posts a platform message into the traveler↔host thread for a booking,
   * creating the thread if it does not exist yet. Best-effort: booking flows
   * must not fail because messaging did.
   *
   * `photoUrls` are posted as image bubbles right after the text. They add no
   * unread count and no push of their own: the text message already announces
   * the event, and four photos must not read as five notifications.
   */
  async postBookingSystemMessage(
    booking: Pick<Booking, 'id' | 'travelerId' | 'hostId' | 'propertyId'>,
    body: string,
    photoUrls: string[] = [],
  ): Promise<void> {
    try {
      if (!booking.hostId) return;

      const conversation = await this.findOrCreate(
        booking.travelerId,
        booking.hostId,
        booking.propertyId ?? null,
        booking.id,
      );

      const { message, updated } = await this.dataSource.transaction(
        async (manager) => {
          const saved = await manager.save(
            manager.create(Message, {
              conversationId: conversation.id,
              senderId: null,
              senderSide: MessageSenderSide.system,
              type: MessageType.system,
              body,
            }),
          );
          const conv = await this.bumpConversation(
            manager,
            conversation.id,
            saved,
            null,
          );
          return { message: saved, updated: conv };
        },
      );

      await this.fanOut(updated, message, null);
      await this.postSystemPhotos(updated, photoUrls);
    } catch (err) {
      this.logger.error(
        `Failed to post system message for booking ${booking.id}`,
        err as Error,
      );
    }
  }

  /**
   * Appends platform-sent image bubbles, one per URL, in the order given.
   *
   * Each is saved in its own statement on purpose: `created_at` defaults to
   * Postgres `now()`, which is fixed for the life of a transaction, so a single
   * transaction would stamp every photo identically — and messages are ordered
   * and paginated by `created_at`, so ties reorder or drop bubbles.
   *
   * Best-effort and isolated from the text message that is already stored.
   */
  private async postSystemPhotos(
    conversation: Conversation,
    photoUrls: string[],
  ): Promise<void> {
    // `messages.attachment_url` is varchar(1000); an over-long URL would fail
    // the insert, so skip it rather than lose the photos after it.
    const urls = photoUrls.filter((u) => u && u.length <= 1000);
    for (const url of urls) {
      try {
        const saved = await this.messageRepo.save(
          this.messageRepo.create({
            conversationId: conversation.id,
            senderId: null,
            senderSide: MessageSenderSide.system,
            type: MessageType.image,
            attachmentUrl: url,
          }),
        );
        await this.fanOut(conversation, saved, null, { push: false });
      } catch (err) {
        this.logger.error(
          `Failed to post photo into conversation ${conversation.id}`,
          err as Error,
        );
      }
    }
  }
}
