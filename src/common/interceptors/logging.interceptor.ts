import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

/**
 * One line per request.
 *
 * This used to emit two — one when the request arrived, carrying the entire
 * request body serialised as JSON, and one when it finished. A single listing
 * wizard PATCH therefore wrote a multi-kilobyte line, and a handful of hosts
 * editing listings could exhaust a hosted log quota between them. When the
 * platform starts dropping messages it drops the useful ones too, so volume
 * here is a reliability concern, not a tidiness one.
 *
 * What was kept: the completion line, which already carries everything the
 * arrival line did plus the status and duration.
 *
 * Bodies are logged in development only. They were the bulk of the volume, and
 * the redaction list below is allow-by-omission — every new sensitive field has
 * to remember to add itself, which is not a bet worth making in production.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(LoggingInterceptor.name);
  private readonly isProd = process.env.NODE_ENV === 'production';

  /** Uptime pings and doc fetches, which would otherwise dominate the log. */
  private static readonly SKIP = /^\/(api\/v1\/)?(health|healthz|api\/docs)/;

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const { method, url, ip, body } = request;

    if (LoggingInterceptor.SKIP.test(url)) return next.handle();

    const userId = request.user?.id || 'anonymous';
    const now = Date.now();

    if (!this.isProd) {
      const sanitizedBody = this.sanitizeBody(body);
      const userAgent = request.get('user-agent') || '';
      this.logger.debug(
        `[${method}] ${url} - User: ${userId} - IP: ${ip} - UA: ${userAgent}` +
          (sanitizedBody ? ` - Body: ${JSON.stringify(sanitizedBody)}` : ''),
      );
    }

    return next.handle().pipe(
      tap({
        next: () => {
          const { statusCode } = context.switchToHttp().getResponse();
          const delay = Date.now() - now;
          this.logger.log(
            `[${method}] ${url} ${statusCode} ${delay}ms user=${userId}`,
          );
        },
        error: (error) => {
          const delay = Date.now() - now;
          // Errors keep the IP: this is the line someone reads when working
          // out who was hitting what.
          this.logger.error(
            `[${method}] ${url} FAILED ${delay}ms user=${userId} ip=${ip} - ${error.message}`,
          );
        },
      }),
    );
  }

  private sanitizeBody(body: any): any {
    if (!body) return null;

    const sensitiveFields = [
      'password',
      'passwordHash',
      'token',
      'refreshToken',
      'accessToken',
      'code',
      'newPassword',
      'firstName',
      'lastName',
      'addressStreet1',
      'addressStreet2',
      'idDocumentFrontKey',
      'idDocumentBackKey',
      'rawPayload',
    ];

    const sanitized = { ...body };

    for (const field of sensitiveFields) {
      if (sanitized[field]) {
        sanitized[field] = '[REDACTED]';
      }
    }

    return sanitized;
  }
}
