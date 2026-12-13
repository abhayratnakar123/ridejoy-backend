import {
  canRequesterReply,
  lifecycleTimestamps,
  statusAfterRequesterReply,
} from './contact-ticket.constants';

describe('support ticket lifecycle', () => {
  describe('statusAfterRequesterReply', () => {
    it('hands a ticket waiting on the requester back to its assignee', () => {
      expect(statusAfterRequesterReply('waiting_on_user', true)).toBe(
        'in_progress',
      );
    });

    it('returns an unassigned ticket waiting on the requester to the open queue', () => {
      expect(statusAfterRequesterReply('waiting_on_user', false)).toBe('open');
    });

    it('reopens a resolved ticket', () => {
      expect(statusAfterRequesterReply('resolved', true)).toBe('in_progress');
      expect(statusAfterRequesterReply('resolved', false)).toBe('open');
    });

    it('leaves tickets support is already working on alone', () => {
      expect(statusAfterRequesterReply('open', false)).toBe('open');
      expect(statusAfterRequesterReply('in_progress', true)).toBe(
        'in_progress',
      );
    });
  });

  it('only blocks requester replies once a ticket is closed', () => {
    expect(canRequesterReply('closed')).toBe(false);
    expect(canRequesterReply('resolved')).toBe(true);
    expect(canRequesterReply('waiting_on_user')).toBe(true);
  });

  describe('lifecycleTimestamps', () => {
    const now = new Date('2026-09-14T10:00:00Z');

    it('stamps resolution and clears any earlier close', () => {
      expect(lifecycleTimestamps('resolved', now)).toEqual({
        resolvedAt: now,
        closedAt: null,
      });
    });

    it('stamps close without touching the resolution time', () => {
      expect(lifecycleTimestamps('closed', now)).toEqual({ closedAt: now });
    });

    it('clears both when a ticket is reopened', () => {
      for (const status of [
        'open',
        'in_progress',
        'waiting_on_user',
      ] as const) {
        expect(lifecycleTimestamps(status, now)).toEqual({
          resolvedAt: null,
          closedAt: null,
        });
      }
    });
  });
});
