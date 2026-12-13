/**
 * The `data` payload contract between this backend and the RideJoy mobile app.
 *
 * The app does all tap-routing itself: it reads `data.type` (plus the entity id
 * and, for dual-role users, `role`) and opens the matching screen in the matching
 * shell. A `type` outside this vocabulary is not a routing error the app can
 * report — it just silently lands the user on a tab — so every push built here
 * goes through these helpers rather than hand-written string literals.
 *
 * Source of truth: `push-notifications-backend.md` §3 (routing reference) and
 * `deep-linking.md` (the canonical URL paths mirrored in `link`).
 */

/** Which shell the app switches to before routing. Lowercase, per the contract. */
export const PushRole = { host: 'host', traveler: 'traveler' } as const;
export type PushRole = (typeof PushRole)[keyof typeof PushRole];

/**
 * Android notification channel. The app registers these on first launch; an
 * unknown/omitted id silently falls back to `default`, losing the per-category
 * sound and importance the user configured.
 */
export const PushChannel = {
  messages: 'messages',
  bookings: 'bookings',
  default: 'default',
} as const;
export type PushChannel = (typeof PushChannel)[keyof typeof PushChannel];

/** Booking events the *host* side has a route for. */
export type HostBookingEvent =
  | 'request'
  | 'confirmed'
  | 'cancelled'
  | 'updated';

/** Booking events the *traveler* side has a route for. */
export type TravelerBookingEvent =
  | 'confirmed'
  | 'approved'
  | 'declined'
  | 'cancelled'
  | 'updated';

const WEB_BASE = 'https://www.ridejoy.com';

/**
 * New chat message. `role` is the *recipient's* side of that conversation, which
 * is what decides the shell — not the recipient's account roles, since most users
 * are both host and traveler.
 */
export function messagePushData(
  role: PushRole,
  conversationId: string,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    type: role === PushRole.host ? 'host_new_message' : 'traveler_new_message',
    role,
    conversationId,
    link:
      role === PushRole.host
        ? `${WEB_BASE}/host/chat/${conversationId}`
        : `${WEB_BASE}/chat/${conversationId}`,
    ...extra,
  };
}

/** Booking event addressed to the property owner (host or accepted co-host). */
export function hostBookingPushData(
  event: HostBookingEvent,
  bookingId: string,
): Record<string, string> {
  return {
    type: `host_booking_${event}`,
    role: PushRole.host,
    bookingId,
    link: `${WEB_BASE}/host/booking/${bookingId}`,
  };
}

/** Booking event addressed to the guest. */
export function travelerBookingPushData(
  event: TravelerBookingEvent,
  bookingId: string,
): Record<string, string> {
  return {
    type: `traveler_booking_${event}`,
    role: PushRole.traveler,
    bookingId,
    link: `${WEB_BASE}/trip/${bookingId}`,
  };
}

/**
 * Does this notification `type` deserve the "important" flag in the inbox?
 *
 * Every booking event does — a request awaiting approval, a confirmation, a
 * decline or a cancellation each changes money or plans. Chat messages and
 * support notices do not, or the flag would mark everything and mean nothing.
 */
export function isImportantPushType(type: string): boolean {
  return (
    type.startsWith('host_booking_') || type.startsWith('traveler_booking_')
  );
}

/**
 * A support ticket changed in a way the requester can see: a reply from support
 * or a status change. The app has no ticket screen yet, so until one ships this
 * `type` routes nowhere and the tap lands on the default tab.
 */
export function supportTicketPushData(
  ticketNumber: string,
): Record<string, string> {
  return {
    type: 'support_ticket_updated',
    ticketNumber,
    link: `${WEB_BASE}/support/tickets/${ticketNumber}`,
  };
}
