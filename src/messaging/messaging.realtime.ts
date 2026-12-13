import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';

/**
 * Holds the socket.io server instance so `MessagingService` can broadcast
 * without importing the gateway (which imports the service — a cycle).
 * `MessagingGateway.afterInit()` injects the server here.
 *
 * Every emit is addressed to a per-user room (`user:<id>`), never to a
 * conversation room: authorization is decided once, server-side, when the
 * recipient list is built. A client cannot join its way into someone else's
 * thread because there is no thread room to join.
 *
 * NOTE (multi-instance): with more than one API process, socket.io needs the
 * Redis adapter (`@socket.io/redis-adapter`) or a user connected to instance A
 * will not receive events emitted from instance B. Single instance today.
 */
@Injectable()
export class MessagingRealtime {
  private readonly logger = new Logger(MessagingRealtime.name);
  private server: Server | null = null;

  setServer(server: Server): void {
    this.server = server;
  }

  // ─── Presence: "is this person in RideJoy right now?" ─────────────────────
  // Open sockets per user (the app), plus the last heartbeat from a browser
  // tab (the website, which has no socket). A closed tab says goodbye at once;
  // a tab that just vanishes stops beating and drops off within a minute.
  private readonly sockets = new Map<string, number>();
  private readonly beats = new Map<string, number>();
  static readonly HEARTBEAT_TTL_MS = 60_000;

  socketOpened(userId: string): boolean {
    const was = this.isOnline(userId);
    this.sockets.set(userId, (this.sockets.get(userId) ?? 0) + 1);
    return !was;
  }

  socketClosed(userId: string): boolean {
    const n = (this.sockets.get(userId) ?? 1) - 1;
    if (n <= 0) this.sockets.delete(userId);
    else this.sockets.set(userId, n);
    return !this.isOnline(userId);
  }

  /** A browser tab says "still here". True when this brings them online. */
  heartbeat(userId: string, now = Date.now()): boolean {
    const was = this.isOnline(userId, now);
    this.beats.set(userId, now);
    return !was;
  }

  /** A browser tab closed or went to the background. True when now offline. */
  goodbye(userId: string): boolean {
    this.beats.delete(userId);
    return !this.isOnline(userId);
  }

  isOnline(userId: string, now = Date.now()): boolean {
    if ((this.sockets.get(userId) ?? 0) > 0) return true;
    const beat = this.beats.get(userId);
    return (
      beat !== undefined && now - beat < MessagingRealtime.HEARTBEAT_TTL_MS
    );
  }

  static roomFor(userId: string): string {
    return `user:${userId}`;
  }

  /**
   * Kicks every live socket belonging to a user — used when an admin suspends
   * them. `MessagingGateway.handleConnection` authorizes only at handshake, so
   * without this an already-connected socket keeps sending messages after the
   * suspension lands; the message handlers check `client.userId`, never
   * `suspended`.
   *
   * The reason is emitted first so the client can show a "suspended" screen
   * instead of silently retrying, but that is best-effort: the disconnect
   * follows immediately and a client may only ever observe the close.
   */
  disconnectUser(userId: string, reason: string): void {
    if (!this.server) return;
    const room = MessagingRealtime.roomFor(userId);
    try {
      this.server.to(room).emit('session:revoked', { reason });
      // `close: true` drops the underlying connection instead of only leaving
      // the namespace — otherwise the transport stays open and can re-emit.
      this.server.in(room).disconnectSockets(true);
      this.logger.log(`Disconnected sockets for user ${userId}: ${reason}`);
    } catch (err) {
      this.logger.error(
        `Failed to disconnect sockets for user ${userId}`,
        err as Error,
      );
    }
  }

  /** Best-effort fan-out; realtime delivery must never fail a write. */
  emitToUsers(userIds: string[], event: string, payload: unknown): void {
    if (!this.server) return;
    const rooms = [...new Set(userIds)].map((id) =>
      MessagingRealtime.roomFor(id),
    );
    if (rooms.length === 0) return;
    try {
      this.server.to(rooms).emit(event, payload);
    } catch (err) {
      this.logger.error(`Failed to emit ${event}`, err as Error);
    }
  }
}
