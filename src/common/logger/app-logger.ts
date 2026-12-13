import { ConsoleLogger } from '@nestjs/common';

/**
 * Nest's own bootstrap logging, silenced in production.
 *
 * `RouterExplorer` emits one `Mapped {…} route` line for **every route in the
 * application**, and with ~40 feature modules that is several hundred lines on
 * every single boot — before the app has served a request. `InstanceLoader` and
 * `RoutesResolver` add one more per module and per controller. On Railway that
 * alone exhausts the log quota, and the platform starts dropping messages:
 * whatever actually went wrong is discarded along with the noise, which is the
 * worst possible failure mode for a log.
 *
 * Suppressed by context rather than by level, so the application's own
 * `logger.log()` calls — booking cancellations, refund settlements, policy
 * approvals — still come through. Dropping to `['error', 'warn']` would have
 * silenced those too.
 *
 * Kept in development: watching routes map is genuinely useful when you have
 * just added a controller and want to know whether it mounted where you think.
 */
const BOOTSTRAP_CONTEXTS = new Set([
  'InstanceLoader',
  'RoutesResolver',
  'RouterExplorer',
  'NestFactory',
  'NestApplication',
]);

export class AppLogger extends ConsoleLogger {
  private readonly quiet: boolean;

  constructor(quiet: boolean) {
    super();
    this.quiet = quiet;
  }

  log(message: unknown, ...rest: unknown[]): void {
    if (this.quiet && BOOTSTRAP_CONTEXTS.has(this.contextOf(rest))) return;
    super.log(message as string, ...(rest as string[]));
  }

  /**
   * Nest passes the context as the last argument, falling back to the logger's
   * own when a caller set one via `new Logger('Name')`.
   */
  private contextOf(rest: unknown[]): string {
    const last = rest[rest.length - 1];
    return typeof last === 'string' ? last : (this.context ?? '');
  }
}
