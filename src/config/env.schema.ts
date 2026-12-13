import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url().optional(),
    NPS_API_KEY: z.string().min(1),
    NPS_API_BASE_URL: z
      .string()
      .url()
      .default('https://developer.nps.gov/api/v1'),
    // Admin auth — separate from traveler/host JWT
    ADMIN_JWT_SECRET: z.string().min(32),
    ADMIN_SEED_EMAIL: z.string().email().optional(),
    ADMIN_SEED_PASSWORD: z.string().min(8).optional(),
    // Cloudflare R2 — optional
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_BUCKET: z.string().min(1).optional(),
    R2_PUBLIC_URL: z.string().url().optional(),

    // Smart search — optional. Without a key the free built-in reader handles
    // every search; with one, Claude fills in what that reader missed.
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    SMART_SEARCH_MODEL: z.string().min(1).default('claude-haiku-5-5'),

    // ── ridejoy-v1 env vars ──────────────────────────────────────────────────
    // APP_URL: z.string().url().default('http://192.168.18.69:4000'),
    FRONTEND_URL: z.string().url().optional(),
    // Comma-separated browser origins allowed by CORS (HTTP + socket.io).
    // Required in production — see superRefine below.
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    // User JWT (separate from admin JWT above)
    JWT_ACCESS_SECRET: z.string().min(32).optional(),
    JWT_REFRESH_SECRET: z.string().min(32).optional(),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL: z.string().default('30d'),
    BCRYPT_COST: z.coerce.number().default(12),
    // Twilio (blank in dev → console mock)
    TWILIO_ACCOUNT_SID: z.string().default(''),
    TWILIO_AUTH_TOKEN: z.string().default(''),
    TWILIO_FROM_NUMBER: z.string().default(''),
    TWILIO_MESSAGING_SERVICE_SID: z.string().default(''),
    // Email
    EMAIL_PROVIDER: z.string().default('sendgrid'),
    SENDGRID_API_KEY: z.string().default(''),
    EMAIL_FROM: z.string().default('no-reply@ridejoy.test'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    // Inbox for new waitlist-signup notifications (falls back to EMAIL_FROM)
    WAITLIST_NOTIFY_EMAIL: z.string().email().optional(),
    // Inbox for host insurance requests (falls back to WAITLIST_NOTIFY_EMAIL, then EMAIL_FROM)
    INSURANCE_NOTIFY_EMAIL: z.string().email().optional(),
    // Inbox for new support tickets (falls back to WAITLIST_NOTIFY_EMAIL, then EMAIL_FROM)
    SUPPORT_NOTIFY_EMAIL: z.string().email().optional(),
    // AWS S3
    AWS_REGION: z.string().default('us-east-1'),
    AWS_ACCESS_KEY_ID: z.string().default(''),
    AWS_SECRET_ACCESS_KEY: z.string().default(''),
    S3_ID_DOCS_BUCKET: z.string().default('ridejoy-id-docs-dev'),
    S3_FORMS_BUCKET: z.string().default('ridejoy-forms-dev'),
    S3_KMS_KEY_ID: z.string().default(''),
    S3_ENDPOINT: z.string().default(''),
    S3_FORCE_PATH_STYLE: z.coerce.boolean().default(false),
    // Checkr
    CHECKR_API_KEY: z.string().default(''),
    CHECKR_PACKAGE_SLUG: z.string().default('tasker_pro'),
    CHECKR_WEBHOOK_SECRET: z.string().default(''),
    // Document versions
    TERMS_VERSION: z.string().default('2026-04-01'),
    PRIVACY_VERSION: z.string().default('2026-04-01'),
    BACKGROUND_CHECK_CONSENT_VERSION: z.string().default('2026-04-01'),
    // Cloudinary
    CLOUDINARY_CLOUD_NAME: z.string().default(''),
    CLOUDINARY_API_KEY: z.string().default(''),
    CLOUDINARY_API_SECRET: z.string().default(''),
    // Stripe
    STRIPE_SECRET_KEY: z.string().default(''),
    STRIPE_WEBHOOK_SECRET: z.string().default(''),
    STRIPE_CONNECT_WEBHOOK_SECRET: z.string().default(''),
    STRIPE_CURRENCY: z.string().default('usd'),
    // Stripe Connect — return/refresh URLs after host completes onboarding
    STRIPE_CONNECT_RETURN_URL: z.string().url().optional(),
    STRIPE_CONNECT_REFRESH_URL: z.string().url().optional(),
    // Booking
    SERVICE_FEE_PERCENT: z.coerce.number().default(10),
    // Push notifications (Firebase Cloud Messaging) — blank in dev → console mock.
    // Provide the Admin SDK service account as a JSON string (preferred for hosted
    // envs like Railway) OR a path to the JSON file. NOT the google-services.json
    // / GoogleService-Info.plist client files.
    FIREBASE_SERVICE_ACCOUNT_JSON: z.string().default(''),
    FIREBASE_SERVICE_ACCOUNT_PATH: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (
      env.NODE_ENV === 'production' &&
      !(env.CORS_ALLOWED_ORIGINS ?? '').split(',').some((o) => o.trim())
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'CORS_ALLOWED_ORIGINS is required in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
