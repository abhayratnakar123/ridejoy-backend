/**
 * Support-ticket vocabulary shared by the requester API (`/contact`) and the
 * admin console (`/admin/contact`).
 *
 * Category and priority are stored as plain strings, so adding one is a code
 * change here rather than a migration. Status is a Postgres enum because the
 * lifecycle rules below depend on the exact set.
 */
export const TICKET_STATUSES = [
  'open',
  'in_progress',
  'waiting_on_user',
  'resolved',
  'closed',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** Statuses support still has to act on — the admin queue's default view. */
export const ACTIVE_TICKET_STATUSES: TicketStatus[] = [
  'open',
  'in_progress',
  'waiting_on_user',
];

export const TICKET_CATEGORIES = [
  'general',
  'booking',
  'payment',
  'listing',
  'account',
  'verification',
  'technical',
  'feedback',
  'other',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export type TicketEventType =
  | 'created'
  | 'reply'
  | 'note'
  | 'status_changed'
  | 'assigned'
  | 'priority_changed'
  | 'category_changed';

/** `internal` events (notes, assignment, triage) are never shown to the requester. */
export type TicketEventVisibility = 'public' | 'internal';

export type TicketAuthorType = 'user' | 'admin' | 'system';

/** Event types the requester's ticket view includes, when also `public`. */
export const REQUESTER_EVENT_TYPES: TicketEventType[] = [
  'created',
  'reply',
  'status_changed',
];

/** How a status reads to the requester — push notifications and the app. */
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_on_user: 'Waiting for your reply',
  resolved: 'Resolved',
  closed: 'Closed',
};

/** A closed ticket is final; the requester opens a new one instead. */
export function canRequesterReply(status: TicketStatus): boolean {
  return status !== 'closed';
}

/**
 * Where a ticket goes when the requester replies. Their reply hands the ticket
 * back to support: one that was waiting on them, or one marked resolved,
 * returns to the queue — to its assignee when it has one.
 */
export function statusAfterRequesterReply(
  status: TicketStatus,
  hasAssignee: boolean,
): TicketStatus {
  if (status === 'waiting_on_user' || status === 'resolved') {
    return hasAssignee ? 'in_progress' : 'open';
  }
  return status;
}

/**
 * Lifecycle timestamps to write when a ticket moves to `status`. Closing keeps
 * an earlier resolution time; moving back to any working status reopens the
 * ticket and clears both.
 */
export function lifecycleTimestamps(
  status: TicketStatus,
  now: Date,
): { resolvedAt?: Date | null; closedAt?: Date | null } {
  if (status === 'resolved') return { resolvedAt: now, closedAt: null };
  if (status === 'closed') return { closedAt: now };
  return { resolvedAt: null, closedAt: null };
}
