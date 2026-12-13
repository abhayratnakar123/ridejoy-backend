import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Conversation } from '../../messaging/entities/conversation.entity';
import { Message } from '../../messaging/entities/message.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { User } from '../../users/entities/user.entity';
import { Property } from '../../modules/properties/entities/property.entity';
import { AuditLogService } from '../audit/audit-log.service';
import {
  ConversationListQueryDto,
  ConversationMessagesQueryDto,
} from './dto/conversation-list-query.dto';

/**
 * Read-only access to traveler ↔ host messaging for auditing and monitoring.
 *
 * Nothing here can send, edit or delete a message, and reading a thread never
 * touches its unread counters, so neither side can tell an admin looked.
 * Every thread an admin opens is written to the audit log
 * (`admin.conversation.view`), so access to private messages is itself
 * accountable.
 */
interface ConversationHeader {
  id: string;
  status: string;
  traveler_id: string;
  host_id: string;
  [column: string]: unknown;
}

@Injectable()
export class AdminConversationsService {
  constructor(
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(Message)
    private readonly messages: Repository<Message>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly audit: AuditLogService,
  ) {}

  async list(q: ConversationListQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;

    const qb = this.conversations
      .createQueryBuilder('c')
      .leftJoin(User, 'traveler', 'traveler.id = c.traveler_id')
      .leftJoin(User, 'host', 'host.id = c.host_id')
      .leftJoin(Property, 'property', 'property.id = c.property_id')
      .select([
        'c.id AS id',
        'c.status AS status',
        'c.traveler_id AS traveler_id',
        'traveler.first_name AS traveler_first_name',
        'traveler.last_name AS traveler_last_name',
        'traveler.email AS traveler_email',
        'c.host_id AS host_id',
        'host.first_name AS host_first_name',
        'host.last_name AS host_last_name',
        'host.email AS host_email',
        'c.property_id AS property_id',
        'property.title AS property_title',
        'c.booking_id AS booking_id',
        'c.last_message_at AS last_message_at',
        'c.last_message_preview AS last_message_preview',
        'c.last_sender_id AS last_sender_id',
        'c.blocked_by_user_id AS blocked_by_user_id',
        'c.created_at AS created_at',
      ])
      .addSelect(
        '(SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.deleted_at IS NULL)::int',
        'message_count',
      )
      // Any request-to-book between this pair, newest first, so the list can
      // badge threads where a booking request is in play.
      .addSelect(
        `(SELECT b.status FROM bookings b
            JOIN properties p ON p.id = b.property_id
           WHERE b.traveler_id = c.traveler_id AND p.owner_id = c.host_id
           ORDER BY b.created_at DESC LIMIT 1)`,
        'latest_booking_status',
      )
      .addSelect(
        `(SELECT b.booking_type FROM bookings b
            JOIN properties p ON p.id = b.property_id
           WHERE b.traveler_id = c.traveler_id AND p.owner_id = c.host_id
           ORDER BY b.created_at DESC LIMIT 1)`,
        'latest_booking_type',
      );

    if (q.userId) {
      qb.andWhere('(c.traveler_id = :userId OR c.host_id = :userId)', {
        userId: q.userId,
      });
    }
    if (q.propertyId) {
      qb.andWhere('c.property_id = :propertyId', { propertyId: q.propertyId });
    }
    if (q.bookingId) {
      qb.andWhere('c.booking_id = :bookingId', { bookingId: q.bookingId });
    }
    if (q.status) {
      qb.andWhere('c.status = :status', { status: q.status });
    }
    if (q.attention === 'host_unanswered') {
      qb.andWhere('c.last_sender_id = c.traveler_id');
    }
    if (q.q) {
      qb.andWhere(
        `(traveler.email ILIKE :q OR host.email ILIKE :q
          OR CONCAT_WS(' ', traveler.first_name, traveler.last_name) ILIKE :q
          OR CONCAT_WS(' ', host.first_name, host.last_name) ILIKE :q
          OR property.title ILIKE :q)`,
        { q: `%${q.q.trim()}%` },
      );
    }

    const total = await qb.clone().getCount();
    const data = await qb
      .orderBy('c.last_message_at', 'DESC', 'NULLS LAST')
      .addOrderBy('c.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<Record<string, unknown>>();

    return { data, page, limit, total };
  }

  async detail(
    id: string,
    q: ConversationMessagesQueryDto,
    adminUserId: string,
    ipAddress: string | null,
  ) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 200;

    const conversation = await this.conversations
      .createQueryBuilder('c')
      .leftJoin(User, 'traveler', 'traveler.id = c.traveler_id')
      .leftJoin(User, 'host', 'host.id = c.host_id')
      .leftJoin(Property, 'property', 'property.id = c.property_id')
      .select([
        'c.id AS id',
        'c.status AS status',
        'c.traveler_id AS traveler_id',
        'traveler.first_name AS traveler_first_name',
        'traveler.last_name AS traveler_last_name',
        'traveler.email AS traveler_email',
        'traveler.phone AS traveler_phone',
        'c.host_id AS host_id',
        'host.first_name AS host_first_name',
        'host.last_name AS host_last_name',
        'host.email AS host_email',
        'host.phone AS host_phone',
        'c.property_id AS property_id',
        'property.title AS property_title',
        'c.booking_id AS booking_id',
        'c.blocked_by_user_id AS blocked_by_user_id',
        'c.created_at AS created_at',
      ])
      .where('c.id = :id', { id })
      .getRawOne<ConversationHeader>();
    if (!conversation) throw new NotFoundException('Conversation not found');

    // Oldest first, the way the thread reads. Deleted messages are kept in the
    // audit view, marked, because "what was said and then removed" is exactly
    // what an audit needs to see.
    const messages = await this.messages
      .createQueryBuilder('m')
      .leftJoin(User, 'sender', 'sender.id = m.sender_id')
      .select([
        'm.id AS id',
        'm.sender_id AS sender_id',
        'm.sender_side AS sender_side',
        'sender.first_name AS sender_first_name',
        'sender.last_name AS sender_last_name',
        'm.type AS type',
        'm.body AS body',
        'm.attachment_url AS attachment_url',
        'm.file_name AS file_name',
        'm.mime_type AS mime_type',
        'm.deleted_at AS deleted_at',
        'm.created_at AS created_at',
      ])
      .where('m.conversation_id = :id', { id })
      .orderBy('m.created_at', 'ASC')
      .addOrderBy('m.id', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<Record<string, unknown>>();
    const messageTotal = await this.messages.count({
      where: { conversationId: id },
    });

    // Every booking or booking request between this traveler and this host,
    // so the admin sees the requests alongside the conversation about them.
    const bookings = await this.bookings
      .createQueryBuilder('b')
      .leftJoin(Property, 'p', 'p.id = b.property_id')
      .select([
        'b.id AS id',
        'b.status AS status',
        'b.booking_type AS booking_type',
        'b.host_approval_status AS host_approval_status',
        'b.host_response_deadline AS host_response_deadline',
        'b.check_in_date AS check_in_date',
        'b.check_out_date AS check_out_date',
        'b.total_cents AS total_cents',
        'b.created_at AS created_at',
        'p.id AS property_id',
        'p.title AS property_title',
      ])
      .where('b.traveler_id = :travelerId', {
        travelerId: conversation.traveler_id,
      })
      .andWhere('p.owner_id = :hostId', { hostId: conversation.host_id })
      .orderBy('b.created_at', 'DESC')
      .getRawMany<Record<string, unknown>>();

    await this.audit.write({
      adminUserId,
      action: 'admin.conversation.view',
      targetType: 'conversation',
      targetId: id,
      payload: { page, limit },
      ipAddress: ipAddress ?? undefined,
    });

    return {
      conversation,
      bookings,
      messages,
      page,
      limit,
      total: messageTotal,
    };
  }
}
