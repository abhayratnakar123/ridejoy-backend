import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Global rate-limit guard. ThrottlerGuard only understands HTTP, so socket.io
 * handlers (messaging gateway) are skipped rather than crashing on a missing
 * response object.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    return context.getType() !== 'http';
  }

  /**
   * Admin sign-in arrives through the website's server, so every admin's
   * attempts share one IP. Keyed on IP alone, a few wrong tries by anyone
   * (or one test) locked every admin out for 15 minutes. Key it on the email
   * too, so each account keeps its own 5-tries budget.
   */
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const ip = await super.getTracker(req);
    const path = String(req?.originalUrl ?? req?.url ?? '');
    const email = req?.body?.email;
    if (
      path.includes('/admin/auth/login') &&
      typeof email === 'string' &&
      email.trim()
    ) {
      return `${ip}:${email.trim().toLowerCase()}`;
    }
    return ip;
  }
}
