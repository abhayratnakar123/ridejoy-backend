import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import {
  verifyEmailTemplate,
  resetPasswordTemplate,
  bookingConfirmationTravelerTemplate,
  reviewRequestHostTemplate,
  reviewRequestTravelerTemplate,
  type ReviewRequestEmailData,
  bookingConfirmationHostTemplate,
  bookingCancellationTravelerTemplate,
  bookingCancellationHostTemplate,
  earlyAccessWelcomeTemplate,
  earlyAccessSignupNotificationTemplate,
  welcomeTemplate,
  insuranceRequestNotificationTemplate,
  supportTicketNotificationTemplate,
  supportTicketReceivedTemplate,
  SupportTicketEmailData,
  BookingEmailData,
  BookingCancellationEmailData,
  EarlyAccessEmailData,
  WelcomeEmailData,
  InsuranceRequestEmailData,
  cancellationPolicyRejectedTemplate,
  type CancellationPolicyRejectedEmailData,
} from './templates/email-templates';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly provider: string;
  private readonly apiKey: string;
  private readonly fromEmail: string;

  constructor(private readonly configService: ConfigService) {
    this.provider =
      this.configService.get<string>('EMAIL_PROVIDER') || 'sendgrid';
    this.apiKey = this.configService.get<string>('SENDGRID_API_KEY') || '';
    this.fromEmail =
      this.configService.get<string>('EMAIL_FROM') || 'no-reply@ridejoy.test';
  }

  private getTransporter() {
    const smtpHost = this.configService.get<string>('SMTP_HOST');
    const smtpPort = this.configService.get<number>('SMTP_PORT') || 587;
    const smtpUser = this.configService.get<string>('SMTP_USER');
    const smtpPass = this.configService.get<string>('SMTP_PASS');

    if (smtpHost && smtpUser && smtpPass) {
      return nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
    }

    return null;
  }

  /**
   * Send email
   * In development mode without SMTP config, logs the email content to console
   */
  async sendEmail(to: string, subject: string, html: string): Promise<void> {
    const transporter = this.getTransporter();

    if (!transporter) {
      // Development mode: log to console
      this.logger.log(`[MOCK Email] Sending email to ${to}`);
      console.log(`\n========== EMAIL MOCK ==========`);
      console.log(`To: ${to}`);
      console.log(`From: ${this.fromEmail}`);
      console.log(`Subject: ${subject}`);
      console.log(`Body: ${html}`);
      console.log(`================================\n`);
      return;
    }

    // Production mode: send actual email via SMTP
    try {
      await transporter.sendMail({
        from: this.fromEmail,
        to,
        subject,
        html,
      });
      this.logger.log(`Email sent to ${to}: ${subject}`);
    } catch (error) {
      this.logger.error(`Failed to send email to ${to}:`, error);
      throw error;
    }
  }

  /**
   * Send email verification email
   */
  async sendEmailVerification(
    to: string,
    verificationUrl: string,
  ): Promise<void> {
    await this.sendEmail(
      to,
      'Verify your RideJoy email',
      verifyEmailTemplate(verificationUrl),
    );
  }

  async sendPasswordReset(to: string, resetUrl: string): Promise<void> {
    await this.sendEmail(
      to,
      'Reset your RideJoy password',
      resetPasswordTemplate(resetUrl),
    );
  }

  /** The morning after checkout, to the traveler. */
  async sendReviewRequestToTraveler(
    to: string,
    data: ReviewRequestEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `How was your stay at ${data.propertyTitle}?`,
      reviewRequestTravelerTemplate(data),
    );
  }

  /** The morning after checkout, to the host. */
  async sendReviewRequestToHost(
    to: string,
    data: ReviewRequestEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `How was hosting ${data.otherName}?`,
      reviewRequestHostTemplate(data),
    );
  }

  /** Booking confirmation sent to the traveler who made the booking. */
  async sendBookingConfirmationToTraveler(
    to: string,
    data: BookingEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `Your RideJoy booking is confirmed — ${data.propertyTitle}`,
      bookingConfirmationTravelerTemplate(data),
    );
  }

  /** New-booking notification sent to the host of the booked property. */
  async sendBookingConfirmationToHost(
    to: string,
    data: BookingEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `New booking — ${data.propertyTitle}`,
      bookingConfirmationHostTemplate(data),
    );
  }

  /** Cancellation + refund notice sent to the traveler. */
  async sendBookingCancellationToTraveler(
    to: string,
    data: BookingCancellationEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `Your RideJoy booking was cancelled — ${data.propertyTitle}`,
      bookingCancellationTravelerTemplate(data),
    );
  }

  /** Cancellation confirmation sent to the host. */
  async sendBookingCancellationToHost(
    to: string,
    data: BookingCancellationEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `Booking cancelled — ${data.propertyTitle}`,
      bookingCancellationHostTemplate(data),
    );
  }

  /** Welcome/orientation email sent once, on successful registration. */
  async sendWelcome(to: string, data: WelcomeEmailData): Promise<void> {
    const siteUrl =
      this.configService.get<string>('FRONTEND_URL') ||
      'https://www.ridejoy.com';
    await this.sendEmail(
      to,
      data.firstName?.trim()
        ? `Welcome to RideJoy, ${data.firstName.trim()}`
        : 'Welcome to RideJoy',
      welcomeTemplate(data, siteUrl),
    );
  }

  /** Welcome email sent to a new early-access (waitlist) signup. */
  async sendEarlyAccessWelcome(data: EarlyAccessEmailData): Promise<void> {
    const siteUrl =
      this.configService.get<string>('FRONTEND_URL') ||
      'https://www.ridejoy.com';
    await this.sendEmail(
      data.email,
      `You're on the list, ${data.name} — welcome to RideJoy`,
      earlyAccessWelcomeTemplate(data, siteUrl),
    );
  }

  /** Internal notification to the team inbox about a new signup. */
  async sendEarlyAccessSignupNotification(
    data: EarlyAccessEmailData,
  ): Promise<void> {
    const to =
      this.configService.get<string>('WAITLIST_NOTIFY_EMAIL') || this.fromEmail;
    await this.sendEmail(
      to,
      `New waitlist signup: ${data.name} (${data.intent})`,
      earlyAccessSignupNotificationTemplate(data),
    );
  }

  /**
   * Notifies admin that a host requested insurance while creating a listing.
   * Sends to INSURANCE_NOTIFY_EMAIL, falling back to WAITLIST_NOTIFY_EMAIL,
   * then EMAIL_FROM.
   */
  async sendInsuranceRequestNotification(
    data: InsuranceRequestEmailData,
  ): Promise<void> {
    const to =
      this.configService.get<string>('INSURANCE_NOTIFY_EMAIL') ||
      this.configService.get<string>('WAITLIST_NOTIFY_EMAIL') ||
      this.fromEmail;
    await this.sendEmail(
      to,
      `Insurance requested: ${data.name}`,
      insuranceRequestNotificationTemplate(data),
    );
  }

  /**
   * Tells the support inbox a ticket was opened. Sends to SUPPORT_NOTIFY_EMAIL,
   * falling back to WAITLIST_NOTIFY_EMAIL, then EMAIL_FROM.
   */
  async sendSupportTicketNotification(
    data: SupportTicketEmailData,
  ): Promise<void> {
    const to =
      this.configService.get<string>('SUPPORT_NOTIFY_EMAIL') ||
      this.configService.get<string>('WAITLIST_NOTIFY_EMAIL') ||
      this.fromEmail;
    await this.sendEmail(
      to,
      `New support ticket ${data.ticketNumber}: ${data.subject}`,
      supportTicketNotificationTemplate(data),
    );
  }

  /** Confirms to the requester that their ticket was received. */
  async sendSupportTicketReceived(
    to: string,
    data: SupportTicketEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      `We received your request — ${data.ticketNumber}`,
      supportTicketReceivedTemplate(data),
    );
  }

  /**
   * Tells a host their custom cancellation policy was turned down.
   *
   * Sent best-effort by the caller: the rejection itself is already recorded,
   * so a mail failure must never make the admin think the decision failed.
   */
  async sendCancellationPolicyRejected(
    to: string,
    data: CancellationPolicyRejectedEmailData,
  ): Promise<void> {
    await this.sendEmail(
      to,
      data.listingIsParked
        ? `Action needed: your listing isn't live yet`
        : `About your cancellation policy`,
      cancellationPolicyRejectedTemplate(data),
    );
  }
}
