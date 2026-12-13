import { envSchema } from './env.schema';

describe('envSchema', () => {
  it('accepts a minimal env object (R2 vars are optional in P1)', () => {
    const result = envSchema.parse({
      NODE_ENV: 'development',
      PORT: '4000',
      DATABASE_URL: 'postgres://u:p@localhost:5432/db',
      REDIS_URL: 'redis://localhost:6379',
      NPS_API_KEY: 'k'.repeat(40),
      ADMIN_JWT_SECRET: 's'.repeat(32),
    });
    expect(result.PORT).toBe(4000);
    expect(result.R2_BUCKET).toBeUndefined();
  });

  it('throws when DATABASE_URL is missing', () => {
    expect(() => envSchema.parse({})).toThrow(/DATABASE_URL/);
  });
});
