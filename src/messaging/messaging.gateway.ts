import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Server, Socket } from 'socket.io';
import { getCorsOrigins } from '../config/cors';
import { User } from '../users/entities/user.entity';
import { MessagingService } from './messaging.service';
import { MessagingRealtime } from './messaging.realtime';
import type { MessageAttachmentType } from './entities/message.entity';

interface AuthedSocket extends Socket {
  userId?: string;
}

/**
 * Realtime channel for chat.
 *
 * Auth happens once, at connection: the client presents the same
 * JWT_ACCESS_SECRET access token it uses for REST, in `handshake.auth.token`.
 * An unauthenticated socket is disconnected immediately rather than left idle.
 *
 * Each socket joins exactly one room — its own `user:<id>` — and the server
 * decides who receives what. There are no per-conversation rooms to join, so a
 * client cannot subscribe itself into a thread it has no access to.
 *
 * Writes are delegated to MessagingService, the same path REST uses, so
 * authorization and unread accounting cannot drift between transports.
 */
@WebSocketGateway({
  namespace: '/ws/messaging',
  cors: {
    origin: getCorsOrigins(),
    credentials: true,
  },
})
export class MessagingGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(MessagingGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly messaging: MessagingService,
    private readonly realtime: MessagingRealtime,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
  ) {}

  afterInit(server: Server): void {
    this.realtime.setServer(server);
    this.logger.log('Messaging gateway ready on /ws/messaging');
  }

  async handleConnection(client: AuthedSocket): Promise<void> {
    try {
      const token = this.extractToken(client);
      if (!token) return this.reject(client, 'Missing access token');

      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        type?: string;
      }>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });

      // Same realm check the HTTP strategy performs — a refresh token must not
      // buy a socket, and admin-realm tokens can never validate here.
      if (payload.type !== 'access') {
        return this.reject(client, 'Invalid token type');
      }

      const user = await this.userRepo.findOne({
        where: { id: payload.sub },
        select: ['id', 'suspended'],
      });
      if (!user) return this.reject(client, 'User not found');
      if (user.suspended) return this.reject(client, 'Account suspended');

      client.userId = user.id;
      await client.join(MessagingRealtime.roomFor(user.id));
      client.emit('connected', { userId: user.id });
      if (this.realtime.socketOpened(user.id)) {
        void this.messaging.announcePresence(user.id, true);
      }
    } catch {
      this.reject(client, 'Authentication failed');
    }
  }

  handleDisconnect(client: AuthedSocket): void {
    if (client.userId) {
      this.logger.debug(`Socket disconnected for user ${client.userId}`);
      if (this.realtime.socketClosed(client.userId)) {
        void this.messaging.announcePresence(client.userId, false);
      }
    }
  }

  private extractToken(client: AuthedSocket): string | null {
    // socket.io types `handshake.auth` as `any`; narrow it before use.
    const auth = client.handshake.auth as { token?: unknown } | undefined;
    const fromAuth = auth?.token;
    if (typeof fromAuth === 'string' && fromAuth.trim()) {
      return fromAuth.replace(/^Bearer\s+/i, '').trim();
    }
    const header = client.handshake.headers?.authorization;
    if (typeof header === 'string' && header.trim()) {
      return header.replace(/^Bearer\s+/i, '').trim();
    }
    return null;
  }

  private reject(client: AuthedSocket, reason: string): void {
    client.emit('unauthorized', { message: reason });
    client.disconnect(true);
  }

  // ─── Client → server events ───────────────────────────────────────────────

  /**
   * Send over the socket instead of REST. Returns an ack to the sender so the
   * client can swap its optimistic bubble for the stored message; broadcast to
   * everyone else happens inside the service.
   */
  @SubscribeMessage('message:send')
  async onSend(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody()
    data: {
      conversationId?: string;
      body?: string;
      attachmentUrl?: string;
      attachmentType?: MessageAttachmentType;
      mimeType?: string;
      fileName?: string;
      fileSize?: number;
      clientMessageId?: string;
    },
  ) {
    if (!client.userId) return { ok: false, error: 'Unauthenticated' };
    if (!data?.conversationId) {
      return { ok: false, error: 'conversationId is required' };
    }

    try {
      const { message } = await this.messaging.sendMessage(
        client.userId,
        data.conversationId,
        {
          body: data.body,
          attachmentUrl: data.attachmentUrl,
          attachmentType: data.attachmentType,
          mimeType: data.mimeType,
          fileName: data.fileName,
          fileSize: data.fileSize,
          clientMessageId: data.clientMessageId,
        },
      );
      return { ok: true, message };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  @SubscribeMessage('conversation:read')
  async onRead(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId?: string },
  ) {
    if (!client.userId) return { ok: false, error: 'Unauthenticated' };
    if (!data?.conversationId) {
      return { ok: false, error: 'conversationId is required' };
    }
    try {
      const result = await this.messaging.markRead(
        client.userId,
        data.conversationId,
      );
      return { ok: true, ...result };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  /**
   * Typing indicator. Deliberately not persisted — it is relayed to the other
   * side and forgotten. Access is still checked so it cannot be used to probe
   * for the existence of conversations.
   */
  @SubscribeMessage('typing')
  async onTyping(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId?: string; isTyping?: boolean },
  ) {
    if (!client.userId || !data?.conversationId) return { ok: false };
    try {
      const access = await this.messaging.resolveAccess(
        client.userId,
        data.conversationId,
      );
      const others =
        access.side === 'traveler'
          ? [access.conversation.hostId]
          : [access.conversation.travelerId];

      this.realtime.emitToUsers(others, 'typing', {
        conversationId: data.conversationId,
        userId: client.userId,
        side: access.side,
        isTyping: Boolean(data.isTyping),
      });
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
}
