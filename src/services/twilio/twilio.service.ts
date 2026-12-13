import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import twilio from 'twilio';

@Injectable()
export class TwilioService {
  private readonly logger = new Logger(TwilioService.name);
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromNumber: string;
  private readonly messagingServiceSid: string;
  private readonly client: twilio.Twilio | null;

  constructor(private readonly configService: ConfigService) {
    this.accountSid =
      this.configService.get<string>('TWILIO_ACCOUNT_SID') || '';
    this.authToken = this.configService.get<string>('TWILIO_AUTH_TOKEN') || '';
    this.fromNumber =
      this.configService.get<string>('TWILIO_FROM_NUMBER') || '';
    this.messagingServiceSid =
      this.configService.get<string>('TWILIO_MESSAGING_SERVICE_SID') || '';

    if (this.accountSid && this.authToken) {
      this.client = twilio(this.accountSid, this.authToken);
    } else {
      this.client = null;
    }

    // Boot-time diagnostic so "is Twilio actually configured in prod?" is
    // answerable from the logs. Never prints secret values.
    if (this.client && this.hasSender) {
      const sender = this.messagingServiceSid
        ? `messaging service ${this.maskSid(this.messagingServiceSid)}`
        : `from ${this.fromNumber}`;
      this.logger.log(`Twilio in LIVE mode — account ${this.maskSid(this.accountSid)}, ${sender}`);
    } else {
      const missing: string[] = [];
      if (!this.accountSid) missing.push('TWILIO_ACCOUNT_SID');
      if (!this.authToken) missing.push('TWILIO_AUTH_TOKEN');
      if (!this.messagingServiceSid && !this.fromNumber) {
        missing.push('TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM_NUMBER');
      }
      this.logger.warn(`Twilio in MOCK mode — empty/unset: ${missing.join(', ')}`);
    }
  }

  /** Masks a SID to its prefix + last 4 chars, e.g. "ACxxxx…1a99f". */
  private maskSid(value: string): string {
    return value.length > 8 ? `${value.slice(0, 2)}xxxx…${value.slice(-4)}` : 'set';
  }

  /** True when a real sender (Messaging Service or from-number) is configured. */
  private get hasSender(): boolean {
    return !!(this.messagingServiceSid || this.fromNumber);
  }

  /**
   * Send OTP via SMS. `message` overrides the default wording (it must contain
   * the code); unlike `sendSms`, a send failure is thrown, because the caller
   * is waiting on this code.
   */
  async sendOtp(phone: string, code: string, message?: string): Promise<void> {
    if (!this.client || !this.hasSender) {
      // Development mode: log to console
      this.logger.log(`[MOCK Twilio] Sending OTP to ${phone}: ${code}`);
      console.log(`\n========== TWILIO MOCK ==========`);
      console.log(`To: ${phone}`);
      console.log(`OTP Code: ${code}`);
      console.log(`================================\n`);
      return;
    }

    // Production mode: use actual Twilio SDK. Prefer a Messaging Service
    // (handles the sender pool, compliance, and the toll-free number) and
    // fall back to a plain from-number when no Messaging Service is set.
    try {
      await this.client.messages.create({
        body: message ?? `Your RideJoy verification code is: ${code}`,
        to: phone,
        ...(this.messagingServiceSid
          ? { messagingServiceSid: this.messagingServiceSid }
          : { from: this.fromNumber }),
      });
      this.logger.log(`OTP sent to ${phone}`);
    } catch (error) {
      this.logger.error(`Failed to send OTP to ${phone}:`, error);
      throw error;
    }
  }

  /**
   * Send a transactional SMS. Best-effort: in mock mode (no Twilio creds) it
   * logs the message instead of sending, and any send error is logged and
   * swallowed so SMS can never break the calling flow (e.g. a booking).
   */
  async sendSms(phone: string, body: string): Promise<void> {
    if (!phone) return;

    if (!this.client || !this.hasSender) {
      this.logger.log(`[MOCK Twilio] SMS to ${phone}: ${body}`);
      return;
    }

    try {
      await this.client.messages.create({
        body,
        to: phone,
        ...(this.messagingServiceSid
          ? { messagingServiceSid: this.messagingServiceSid }
          : { from: this.fromNumber }),
      });
      this.logger.log(`SMS sent to ${phone}`);
    } catch (error) {
      this.logger.error(`Failed to send SMS to ${phone}:`, error);
    }
  }
}
