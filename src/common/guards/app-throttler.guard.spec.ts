import { AppThrottlerGuard } from './app-throttler.guard';

describe('AppThrottlerGuard tracker', () => {
  const guard = Object.create(AppThrottlerGuard.prototype) as AppThrottlerGuard;
  const track = (req: Record<string, unknown>) =>
    (
      guard as unknown as { getTracker: (r: unknown) => Promise<string> }
    ).getTracker(req);

  it('keys admin sign-in on IP + email so admins do not share one budget', async () => {
    expect(
      await track({
        ip: '1.2.3.4',
        originalUrl: '/api/v1/admin/auth/login',
        body: { email: 'Kitty@RideJoy.com ' },
      }),
    ).toBe('1.2.3.4:kitty@ridejoy.com');
  });

  it('keys everything else on IP', async () => {
    expect(
      await track({
        ip: '1.2.3.4',
        originalUrl: '/api/v1/auth/login',
        body: { email: 'a@b.com' },
      }),
    ).toBe('1.2.3.4');
  });
});
