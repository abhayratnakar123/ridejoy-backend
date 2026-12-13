import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';
import { welcomeTemplate } from './templates/email-templates';

describe('welcomeTemplate', () => {
  const SITE = 'https://www.ridejoy.com';

  it('greets the user by first name', () => {
    const html = welcomeTemplate(
      { firstName: 'Riya', audience: 'traveler' },
      SITE,
    );

    expect(html).toContain('Welcome to RideJoy, Riya!');
  });

  it('falls back to a generic greeting without a first name', () => {
    for (const firstName of [null, undefined, '   ']) {
      const html = welcomeTemplate({ firstName, audience: 'traveler' }, SITE);

      expect(html).toContain('Welcome to RideJoy!');
      expect(html).not.toContain('Welcome to RideJoy, ');
    }
  });

  it('escapes HTML in the name so a crafted signup cannot inject markup', () => {
    const html = welcomeTemplate(
      { firstName: '<script>alert(1)</script>', audience: 'traveler' },
      SITE,
    );

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('shows traveler steps only, for a traveler', () => {
    const html = welcomeTemplate(
      { firstName: 'A', audience: 'traveler' },
      SITE,
    );

    expect(html).toContain('Find a stay');
    expect(html).not.toContain('List your property');
  });

  it('shows host steps only, for a host', () => {
    const html = welcomeTemplate({ firstName: 'A', audience: 'host' }, SITE);

    expect(html).toContain('List your property');
    expect(html).not.toContain('Find a stay');
  });

  it('shows both sets for a dual-role signup', () => {
    const html = welcomeTemplate({ firstName: 'A', audience: 'both' }, SITE);

    expect(html).toContain('Find a stay');
    expect(html).toContain('List your property');
    expect(html).toContain('switch profiles');
  });

  it('links to the site and carries no account-acting token', () => {
    const html = welcomeTemplate({ firstName: 'A', audience: 'both' }, SITE);

    expect(html).toContain(`href="${SITE}"`);
    expect(html).not.toMatch(/verify|reset-password|token=/i);
  });
});

describe('EmailService.sendWelcome', () => {
  function build(configOverrides: Record<string, string> = {}) {
    const config = {
      get: jest.fn((key: string) => configOverrides[key]),
    } as unknown as ConfigService;
    const service = new EmailService(config);
    const sendEmail = jest
      .spyOn(service, 'sendEmail')
      .mockResolvedValue(undefined);
    return { service, sendEmail };
  }

  it('personalises the subject line when a first name is present', async () => {
    const { service, sendEmail } = build();

    await service.sendWelcome('rider@example.com', {
      firstName: 'Riya',
      audience: 'traveler',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'rider@example.com',
      'Welcome to RideJoy, Riya',
      expect.stringContaining('Welcome to RideJoy, Riya!'),
    );
  });

  it('uses a plain subject line when there is no first name', async () => {
    const { service, sendEmail } = build();

    await service.sendWelcome('rider@example.com', {
      firstName: null,
      audience: 'host',
    });

    expect(sendEmail).toHaveBeenCalledWith(
      'rider@example.com',
      'Welcome to RideJoy',
      expect.any(String),
    );
  });

  it('points the CTA at FRONTEND_URL when configured', async () => {
    const { service, sendEmail } = build({
      FRONTEND_URL: 'https://staging.ridejoy.com',
    });

    await service.sendWelcome('rider@example.com', {
      firstName: 'Riya',
      audience: 'both',
    });

    expect(sendEmail.mock.calls[0][2]).toContain(
      'href="https://staging.ridejoy.com"',
    );
  });
});
