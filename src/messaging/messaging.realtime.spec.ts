import type { Server } from 'socket.io';
import { MessagingRealtime } from './messaging.realtime';

describe('MessagingRealtime.disconnectUser', () => {
  const USER_ID = '00000000-0000-0000-0000-0000000000a1';

  let emit: jest.Mock;
  let disconnectSockets: jest.Mock;
  let to: jest.Mock;
  let inRoom: jest.Mock;
  let realtime: MessagingRealtime;

  beforeEach(() => {
    emit = jest.fn();
    disconnectSockets = jest.fn();
    to = jest.fn().mockReturnValue({ emit });
    inRoom = jest.fn().mockReturnValue({ disconnectSockets });

    realtime = new MessagingRealtime();
    realtime.setServer({ to, in: inRoom } as unknown as Server);
  });

  it('kicks every socket in the user room', () => {
    realtime.disconnectUser(USER_ID, 'Account suspended');

    expect(inRoom).toHaveBeenCalledWith(`user:${USER_ID}`);
    // close: true — leaving the namespace alone would let the transport re-emit.
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });

  it('tells the client why before closing the socket', () => {
    realtime.disconnectUser(USER_ID, 'Account suspended');

    expect(to).toHaveBeenCalledWith(`user:${USER_ID}`);
    expect(emit).toHaveBeenCalledWith('session:revoked', {
      reason: 'Account suspended',
    });
  });

  it('only targets the suspended user', () => {
    realtime.disconnectUser(USER_ID, 'Account suspended');

    expect(inRoom).toHaveBeenCalledTimes(1);
    expect(inRoom).not.toHaveBeenCalledWith('user:someone-else');
  });

  // Suspension must not fail because realtime is unavailable — the DB write is
  // what actually locks the account.
  it('does nothing when no socket server is attached', () => {
    expect(() =>
      new MessagingRealtime().disconnectUser(USER_ID, 'Account suspended'),
    ).not.toThrow();
  });

  it('swallows a socket.io failure', () => {
    disconnectSockets.mockImplementation(() => {
      throw new Error('adapter exploded');
    });

    expect(() =>
      realtime.disconnectUser(USER_ID, 'Account suspended'),
    ).not.toThrow();
  });
});

describe('presence', () => {
  it('is online while a socket is open or a tab keeps beating', () => {
    const rt = new MessagingRealtime();
    expect(rt.isOnline('u1')).toBe(false);
    expect(rt.socketOpened('u1')).toBe(true);
    expect(rt.socketOpened('u1')).toBe(false);
    expect(rt.socketClosed('u1')).toBe(false);
    expect(rt.socketClosed('u1')).toBe(true);
    expect(rt.heartbeat('u1', 1_000)).toBe(true);
    expect(rt.isOnline('u1', 30_000)).toBe(true);
    expect(rt.isOnline('u1', 1_000 + MessagingRealtime.HEARTBEAT_TTL_MS)).toBe(
      false,
    );
    rt.heartbeat('u2');
    expect(rt.goodbye('u2')).toBe(true);
    expect(rt.isOnline('u2')).toBe(false);
  });
});
