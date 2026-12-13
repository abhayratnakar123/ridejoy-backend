const BASE = `
  <div style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
      <tr>
        <td align="center">
          <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
            <!-- Header -->
            <tr>
              <td style="background-color:#FF5857;padding:28px 40px;">
                <p style="margin:0;font-size:22px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">RideJoy</p>
              </td>
            </tr>
            <!-- Body -->
            <tr>
              <td style="padding:40px 40px 32px;">
                {{BODY}}
              </td>
            </tr>
            <!-- Footer -->
            <tr>
              <td style="padding:20px 40px 32px;border-top:1px solid #f0f0f0;">
                <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.6;">
                  You received this email because an action was taken on your RideJoy account.<br>
                  If you didn't request this, please ignore this email or contact support.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </div>
`;

function button(label: string, url: string): string {
  return `
    <table cellpadding="0" cellspacing="0" style="margin:28px 0 8px;">
      <tr>
        <td style="border-radius:8px;background-color:#FF5857;">
          <a href="${url}"
             target="_blank"
             style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;letter-spacing:0.1px;">
            ${label}
          </a>
        </td>
      </tr>
    </table>
  `;
}

function fallbackLink(url: string): string {
  return `
    <p style="margin:16px 0 0;font-size:13px;color:#6b7280;">
      Button not working? Copy and paste this link into your browser:<br>
      <a href="${url}" style="color:#4f46e5;word-break:break-all;">${url}</a>
    </p>
  `;
}

function heading(text: string): string {
  return `<h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;letter-spacing:-0.3px;">${text}</h1>`;
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 12px;font-size:15px;color:#374151;line-height:1.6;">${text}</p>`;
}

function expiry(text: string): string {
  return `<p style="margin:16px 0 0;font-size:13px;color:#9ca3af;">${text}</p>`;
}

function wrap(body: string): string {
  return BASE.replace('{{BODY}}', body);
}

export function verifyEmailTemplate(verificationUrl: string): string {
  return wrap(`
    ${heading('Verify your email address')}
    ${paragraph('Welcome to RideJoy! Please confirm your email address to activate your account.')}
    ${button('Verify Email', verificationUrl)}
    ${fallbackLink(verificationUrl)}
    ${expiry('This link expires in 24 hours.')}
  `);
}

export function resetPasswordTemplate(resetUrl: string): string {
  return wrap(`
    ${heading('Reset your password')}
    ${paragraph('We received a request to reset the password for your RideJoy account.')}
    ${paragraph("Click the button below to choose a new password. If you didn't request a reset, you can safely ignore this email — your password won't change.")}
    ${button('Reset Password', resetUrl)}
    ${fallbackLink(resetUrl)}
    ${expiry('This link expires in 30 minutes.')}
  `);
}

export function hostInviteTemplate(
  inviteUrl: string,
  firstName: string | null,
): string {
  return wrap(`
    ${heading(firstName ? `Welcome to RideJoy, ${firstName}` : 'Welcome to RideJoy')}
    ${paragraph('The RideJoy team has set up a host account for you, and your listings are being prepared.')}
    ${paragraph('Choose a password to sign in to the RideJoy app, review your profile, and manage your listings.')}
    ${button('Set Your Password', inviteUrl)}
    ${fallbackLink(inviteUrl)}
    ${expiry('This link expires in 72 hours. Ask the RideJoy team for a new one if it runs out.')}
  `);
}

export function emailOtpTemplate(otpCode: string): string {
  return wrap(`
    ${heading('Your verification code')}
    ${paragraph('Use the code below to verify your email address. Do not share this code with anyone.')}
    <div style="margin:24px 0;padding:20px;background-color:#f9fafb;border-radius:8px;border:1px solid #e5e7eb;text-align:center;">
      <p style="margin:0;font-size:36px;font-weight:700;color:#111827;letter-spacing:8px;font-family:'Courier New',monospace;">${otpCode}</p>
    </div>
    ${expiry('This code expires in 10 minutes.')}
  `);
}

export interface BookingEmailData {
  propertyTitle: string;
  propertyLocation?: string | null;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  /**
   * A day experience — either a single date, or a multi-day experience
   * spanning `days` consecutive days. `checkOutDate` here is already the real
   * LAST day occupied (not the internal `+1 day` storage form).
   */
  isDayUse?: boolean;
  /** Days the experience spans. 1 for a single date. Ignored when !isDayUse. */
  days?: number;
  guestCount: number;
  horseCount?: number;
  totalFormatted: string;
  bookingId: string;
  /** For the traveler email this is the host's name; for the host email it's the traveler's name. */
  counterpartyName: string;
  viewUrl?: string;
}

function detailsTable(rows: { label: string; value: string }[]): string {
  const body = rows
    .map(
      (r) => `
      <tr>
        <td style="padding:10px 0;font-size:14px;color:#6b7280;border-bottom:1px solid #f0f0f0;">${r.label}</td>
        <td style="padding:10px 0;font-size:14px;color:#111827;font-weight:600;text-align:right;border-bottom:1px solid #f0f0f0;">${r.value}</td>
      </tr>`,
    )
    .join('');
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 8px;border-collapse:collapse;">
      ${body}
    </table>
  `;
}

function bookingDetailRows(
  data: BookingEmailData,
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [
    { label: 'Property', value: data.propertyTitle },
  ];
  if (data.propertyLocation)
    rows.push({ label: 'Location', value: data.propertyLocation });
  if (data.isDayUse) {
    // No night either way — for more than one day, `checkOutDate` is already
    // the real last day (see BookingEmailData), not the internal +1 storage form.
    const days = data.days ?? 1;
    if (days > 1) {
      rows.push(
        { label: 'Dates', value: `${data.checkInDate} – ${data.checkOutDate}` },
        { label: 'Duration', value: `${days} days` },
      );
    } else {
      rows.push(
        { label: 'Date', value: data.checkInDate },
        { label: 'Duration', value: '1 day' },
      );
    }
  } else {
    rows.push(
      { label: 'Check-in', value: data.checkInDate },
      { label: 'Check-out', value: data.checkOutDate },
      { label: 'Nights', value: String(data.nights) },
    );
  }
  rows.push({ label: 'Guests', value: String(data.guestCount) });
  if (data.horseCount && data.horseCount > 0) {
    rows.push({ label: 'Horses', value: String(data.horseCount) });
  }
  rows.push(
    // { label: 'Total', value: data.totalFormatted },
    { label: 'Booking ID', value: data.bookingId },
  );
  return rows;
}

export function bookingConfirmationTravelerTemplate(
  data: BookingEmailData,
): string {
  return wrap(`
    ${heading('Your booking is confirmed 🎉')}
    ${paragraph(`Great news! Your booking with <strong>${data.counterpartyName}</strong> is confirmed. We can't wait for your stay.`)}
    ${detailsTable(bookingDetailRows(data))}
    ${data.viewUrl ? button('View Booking', data.viewUrl) : ''}
    ${paragraph('If you have any questions, reach out to your host through RideJoy.')}
  `);
}

export function bookingConfirmationHostTemplate(
  data: BookingEmailData,
): string {
  return wrap(`
    ${heading('You have a new booking 🎉')}
    ${paragraph(`<strong>${data.counterpartyName}</strong> just booked <strong>${data.propertyTitle}</strong>. Here are the details:`)}
    ${detailsTable(bookingDetailRows(data))}
    ${data.viewUrl ? button('View Booking', data.viewUrl) : ''}
    ${paragraph("Please review the booking and prepare for your guest's arrival.")}
  `);
}

export interface BookingCancellationEmailData extends BookingEmailData {
  /** Formatted refund amount (e.g. "$240.00"), or null/undefined if the traveler was never charged. */
  refundFormatted?: string | null;
  cancelledBy: 'host' | 'traveler';
  /**
   * True when the refund is the whole booking total. Without this the copy
   * called every refund "a full refund", which was already wrong for a partial
   * refund under a strict preset.
   */
  isFullRefund?: boolean;
  /**
   * True when the listing has a custom cancellation policy, so the amount is
   * being reviewed by an admin and no money has moved yet. Takes precedence
   * over `refundFormatted` — saying "you were not charged" here would be
   * plainly false, since the traveler has paid and is waiting.
   */
  refundPending?: boolean;
}

export function bookingCancellationTravelerTemplate(
  data: BookingCancellationEmailData,
): string {
  const refundLine = data.refundPending
    ? paragraph(
        "This listing has its own cancellation policy, so your refund is being reviewed by the RideJoy team. We'll email you as soon as it's finalized.",
      )
    : data.refundFormatted
      ? paragraph(
          `A ${data.isFullRefund ? 'full refund' : 'refund'} of <strong>${data.refundFormatted}</strong> has been issued to your original payment method. It may take 5–10 business days to appear.`,
        )
      : paragraph('You were not charged for this booking.');
  return wrap(`
    ${heading('Your booking was cancelled')}
    ${paragraph(`We're sorry — <strong>${data.counterpartyName}</strong> has cancelled your booking at <strong>${data.propertyTitle}</strong>.`)}
    ${detailsTable(bookingDetailRows(data))}
    ${refundLine}
    ${data.viewUrl ? button('View Booking', data.viewUrl) : ''}
  `);
}

export function bookingCancellationHostTemplate(
  data: BookingCancellationEmailData,
): string {
  return wrap(`
    ${heading('Booking cancelled')}
    ${paragraph(`You've cancelled the booking from <strong>${data.counterpartyName}</strong> at <strong>${data.propertyTitle}</strong>.`)}
    ${detailsTable(bookingDetailRows(data))}
    ${
      data.refundPending
        ? paragraph(
            "The traveler's refund is being reviewed against this listing's cancellation policy. We'll confirm the amount once it's settled.",
          )
        : data.refundFormatted
          ? paragraph(
              `A ${data.isFullRefund ? 'full refund' : 'refund'} of <strong>${data.refundFormatted}</strong> has been issued to the traveler.`,
            )
          : ''
    }
  `);
}

export function cohostInvitationTemplate(
  businessName: string | null | undefined,
  acceptUrl: string,
): string {
  const name = businessName ? `<strong>${businessName}</strong>` : 'a business';

  return wrap(`
    ${heading("You're invited as a co-host!")}
    ${paragraph(`You have been invited to become a co-host for ${name} on RideJoy.`)}
    ${paragraph('As a co-host you will have access to the business profile, form answers, and all properties under this business.')}
    ${button('Accept Invitation', acceptUrl)}
    ${fallbackLink(acceptUrl)}
    ${expiry('This invitation expires in 7 days.')}
  `);
}

// ---------------------------------------------------------------------------
// Early access (waitlist)
// ---------------------------------------------------------------------------

export type EarlyAccessIntent = 'traveler' | 'host' | 'both';

export interface EarlyAccessEmailData {
  name: string;
  email: string;
  intent: EarlyAccessIntent;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const EARLY_ACCESS_INTENT_COPY: Record<EarlyAccessIntent, string> = {
  traveler:
    'You&rsquo;ll be among the first to book horse-friendly stays — real barns, real pastures, hosts who get it.',
  host: 'You&rsquo;ll be among the first to list your property and welcome traveling riders when hosting opens up.',
  both: 'You&rsquo;ll be among the first to book horse-friendly stays — and to list your own property when hosting opens up.',
};

/** Welcome email sent to the person who joined the waitlist. */
export function earlyAccessWelcomeTemplate(
  data: EarlyAccessEmailData,
  siteUrl: string,
): string {
  return wrap(`
    ${heading(`You're on the list, ${escapeHtml(data.name)}!`)}
    ${paragraph('Thanks for requesting early access to RideJoy — the marketplace built by equestrians, for equestrians.')}
    ${paragraph(EARLY_ACCESS_INTENT_COPY[data.intent])}
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f5f5;border-radius:12px;margin:20px 0 8px;">
      <tr>
        <td style="padding:20px 24px;">
          <p style="margin:0 0 12px;font-size:13px;font-weight:700;color:#352359;letter-spacing:1px;text-transform:uppercase;">What happens next</p>
          <p style="margin:0 0 10px;font-size:14px;color:#374151;line-height:1.6;">&nbsp;<strong>Today</strong> — explore 60+ horse-friendly national parks on RideJoy.</p>
          <p style="margin:0 0 10px;font-size:14px;color:#374151;line-height:1.6;">&nbsp;<strong>Summer 2026</strong> — stays go live and bookings open.</p>
          <p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">&nbsp;<strong>You first</strong> — we&rsquo;ll email you before anyone else.</p>
        </td>
      </tr>
    </table>
  `);
}

/** Internal notification sent to the team inbox on each new signup. */
export function earlyAccessSignupNotificationTemplate(
  data: EarlyAccessEmailData,
): string {
  return wrap(`
    ${heading('New early-access signup')}
    ${detailsTable([
      { label: 'Name', value: escapeHtml(data.name) },
      { label: 'Email', value: escapeHtml(data.email) },
      { label: 'Interested as', value: data.intent },
    ])}
  `);
}

export interface InsuranceRequestEmailData {
  name: string;
  email: string;
  phoneNumber: string;
  /** Optional listing this request came from, for context. */
  listingId?: string;
}

/** Internal notification to admin when a host requests insurance while listing. */
export function insuranceRequestNotificationTemplate(
  data: InsuranceRequestEmailData,
): string {
  const rows = [
    { label: 'Name', value: escapeHtml(data.name) },
    { label: 'Email', value: escapeHtml(data.email) },
    { label: 'Phone number', value: escapeHtml(data.phoneNumber) },
  ];
  if (data.listingId) {
    rows.push({ label: 'Listing ID', value: escapeHtml(data.listingId) });
  }
  return wrap(`
    ${heading('New insurance request')}
    ${paragraph('A host requested insurance while creating a listing. Their contact details are below — please follow up.')}
    ${detailsTable(rows)}
  `);
}

export interface SupportTicketEmailData {
  ticketNumber: string;
  subject: string;
  message: string;
  category: string;
  name: string;
  phoneNumber: string;
  /** Null for anonymous tickets. */
  email: string | null;
}

/** Internal notification to the support inbox when a ticket is opened. */
export function supportTicketNotificationTemplate(
  data: SupportTicketEmailData,
): string {
  return wrap(`
    ${heading(`New support ticket ${escapeHtml(data.ticketNumber)}`)}
    ${paragraph('A new support ticket was opened. Details below — reply from the admin panel.')}
    ${detailsTable([
      { label: 'Ticket', value: escapeHtml(data.ticketNumber) },
      { label: 'Category', value: escapeHtml(data.category) },
      { label: 'Subject', value: escapeHtml(data.subject) },
      { label: 'Name', value: escapeHtml(data.name) },
      { label: 'Email', value: escapeHtml(data.email ?? '—') },
      { label: 'Phone number', value: escapeHtml(data.phoneNumber) },
      { label: 'Message', value: escapeHtml(data.message) },
    ])}
  `);
}

/** Confirmation sent to the requester once their ticket is received. */
export function supportTicketReceivedTemplate(
  data: SupportTicketEmailData,
): string {
  return wrap(`
    ${heading('We got your message')}
    ${paragraph(`Thanks for reaching out${data.name ? `, ${escapeHtml(data.name)}` : ''}. Your ticket number is <strong>${escapeHtml(data.ticketNumber)}</strong>. Our team will reply as soon as possible, and you'll get a notification when we do.`)}
    ${detailsTable([
      { label: 'Ticket', value: escapeHtml(data.ticketNumber) },
      { label: 'Subject', value: escapeHtml(data.subject) },
    ])}
  `);
}

/** Which "next steps" copy a newly registered account sees. */
export type WelcomeAudience = 'traveler' | 'host' | 'both';

export interface WelcomeEmailData {
  /** First name if we captured one; the template falls back to a generic greeting. */
  firstName?: string | null;
  audience: WelcomeAudience;
}

const WELCOME_NEXT_STEPS: Record<WelcomeAudience, string[]> = {
  traveler: [
    '<strong>Find a stay</strong> — browse horse-friendly properties near the trails you want to ride.',
    '<strong>Explore parks</strong> — 60+ national parks with campgrounds, trails and rider info.',
    '<strong>Finish your profile</strong> — verified riders get faster booking approvals.',
  ],
  host: [
    '<strong>List your property</strong> — pastures, stalls, paddocks, or a full guest barn.',
    '<strong>Set your availability</strong> — you approve every booking before it is confirmed.',
    '<strong>Complete verification</strong> — required before your listing can go live.',
  ],
  both: [
    '<strong>Find a stay</strong> — browse horse-friendly properties near the trails you want to ride.',
    '<strong>List your property</strong> — you can host and travel from the same account, just switch profiles.',
    '<strong>Finish your profile</strong> — verification unlocks both booking and hosting.',
  ],
};

/**
 * Sent once, right after a successful registration. Deliberately contains no
 * link that acts on the account (no verify token, no password link) — this is
 * a pure orientation email, so it stays safe to re-send and carries nothing
 * sensitive if it is forwarded.
 */
export function welcomeTemplate(
  data: WelcomeEmailData,
  siteUrl: string,
): string {
  const greeting = data.firstName?.trim()
    ? `Welcome to RideJoy, ${escapeHtml(data.firstName.trim())}!`
    : 'Welcome to RideJoy!';

  const steps = WELCOME_NEXT_STEPS[data.audience]
    .map(
      (step) =>
        `<p style="margin:0 0 10px;font-size:14px;color:#374151;line-height:1.6;">&nbsp;${step}</p>`,
    )
    .join('');

  return wrap(`
    ${heading(greeting)}
    ${paragraph('Your account is ready — the marketplace built by equestrians, for equestrians.')}
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f5f5;border-radius:12px;margin:20px 0 8px;">
      <tr>
        <td style="padding:20px 24px;">
          <p style="margin:0 0 12px;font-size:13px;font-weight:700;color:#352359;letter-spacing:1px;text-transform:uppercase;">Getting started</p>
          ${steps}
        </td>
      </tr>
    </table>
    ${button('Open RideJoy', siteUrl)}
    ${paragraph('Questions? Just reply to this email — a real person reads it.')}
  `);
}

/**
 * Told to a host when RideJoy turns down a custom cancellation ladder.
 *
 * The reason is the whole point of this email — it is written by an admin, it
 * is what the host has to act on, and it is the one thing they cannot get
 * anywhere else. Everything around it stays short so the reason is what gets
 * read.
 *
 * Two situations, and conflating them is how a host ends up with a listing
 * dark for a week: a listing parked at `pending_review` is NOT taking bookings
 * and needs action to go live, while an account-wide rejection changes nothing
 * that is currently live — the host's preset simply stays in force.
 */
export interface CancellationPolicyRejectedEmailData {
  /** Host's display name. */
  hostName: string;
  /** The admin's reason, verbatim. */
  reason: string;
  /** Listing title on a per-listing policy; null on an account-wide one. */
  propertyTitle: string | null;
  /** The terms in force meanwhile — 'flexible' | 'moderate' | 'strict'. */
  currentPreset: string;
  /** True when the listing is parked and will not go live until this is fixed. */
  listingIsParked: boolean;
  /** Deep link to the policy screen, when the caller has one. */
  viewUrl?: string | null;
}

export function cancellationPolicyRejectedTemplate(
  data: CancellationPolicyRejectedEmailData,
): string {
  const scopeLine = data.propertyTitle
    ? paragraph(
        `We reviewed the cancellation policy you submitted for <strong>${data.propertyTitle}</strong> and can't approve it as written.`,
      )
    : paragraph(
        "We reviewed the cancellation policy you submitted for your account and can't approve it as written.",
      );

  const consequence = data.listingIsParked
    ? paragraph(
        `<strong>Your listing isn't live yet.</strong> It's waiting on this policy. Update it, or switch to a standard RideJoy policy, and your listing publishes automatically — you don't need to submit it again.`,
      )
    : paragraph(
        `Nothing has changed for your ${data.propertyTitle ? 'listing' : 'listings'} in the meantime. Your <strong>${data.currentPreset}</strong> cancellation terms still apply, and any bookings you've already taken keep the terms they were booked under.`,
      );

  return wrap(`
    ${heading('About your cancellation policy')}
    ${paragraph(`Hi ${data.hostName},`)}
    ${scopeLine}
    ${detailsTable([{ label: 'What to change', value: data.reason }])}
    ${consequence}
    ${paragraph('You can submit a revised policy whenever you like.')}
    ${data.viewUrl ? button('Update your policy', data.viewUrl) : ''}
  `);
}

export interface HostProfileReminderEmailData {
  hostName: string;
  /** What the host still has to do, as plain labels. */
  steps: string[];
  percentComplete: number;
  /** Where the host finishes their profile. */
  url: string;
}

/** An admin nudging a host to finish onboarding so their listing can take bookings. */
export function hostProfileReminderTemplate(
  data: HostProfileReminderEmailData,
): string {
  const items = data.steps
    .map(
      (s) =>
        `<li style="margin:0 0 6px;font-size:15px;color:#374151;line-height:1.5;">${escapeHtml(s)}</li>`,
    )
    .join('');
  return wrap(`
    ${heading('Finish your host profile')}
    ${paragraph(`Hi ${escapeHtml(data.hostName)},`)}
    ${paragraph(`Your RideJoy host profile is ${Math.round(data.percentComplete)}% complete. Travelers are trying to book with you, and you need a complete profile to accept bookings and get paid.`)}
    ${paragraph('Here’s what’s left:')}
    <ul style="margin:0 0 12px;padding-left:20px;">${items}</ul>
    ${button('Complete your profile', data.url)}
    ${fallbackLink(data.url)}
  `);
}

export interface ReviewRequestEmailData {
  firstName: string | null;
  /** The stay, e.g. "Bedded Overnight Stalls". */
  propertyTitle: string;
  /** Traveler email: the host's farm or name. Host email: the guest's first name. */
  otherName: string;
  reviewUrl: string;
}

/** The morning after checkout: "How was your stay?" */
export function reviewRequestTravelerTemplate(
  d: ReviewRequestEmailData,
): string {
  return wrap(`
    ${heading(`How was your stay${d.firstName ? `, ${escapeHtml(d.firstName)}` : ''}? 🐴`)}
    ${paragraph(`We hope you and your horses had a wonderful time at <strong>${escapeHtml(d.propertyTitle)}</strong>. Would you take a minute to tell other riders how it went?`)}
    ${paragraph('Your review helps fellow riders find great places, and it helps hosts like ' + escapeHtml(d.otherName) + ' keep doing what they love.')}
    ${button('Leave a review', d.reviewUrl)}
    ${paragraph('Thank you for riding with RideJoy! 💖')}
  `);
}

/** The morning after checkout: "How was hosting …?" */
export function reviewRequestHostTemplate(d: ReviewRequestEmailData): string {
  return wrap(`
    ${heading(`How was hosting ${escapeHtml(d.otherName)}?`)}
    ${paragraph(`${d.firstName ? `Hi ${escapeHtml(d.firstName)}, thank` : 'Thank'} you for hosting ${escapeHtml(d.otherName)} at <strong>${escapeHtml(d.propertyTitle)}</strong>! Would you take a minute to review your guest?`)}
    ${paragraph('Your review helps other hosts welcome great riders, and it builds trust across the RideJoy community.')}
    ${button('Review your guest', d.reviewUrl)}
    ${paragraph('Thank you for being part of RideJoy! 💖')}
  `);
}
