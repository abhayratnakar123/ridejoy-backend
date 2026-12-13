// Used by both the HTTP CORS config (main.ts) and the socket.io gateway so the
// two can't drift. Production requires CORS_ALLOWED_ORIGINS (see env.schema.ts);
// outside production an unset value falls back to local dev origins, never "any".
const DEV_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:4000',
  'http://localhost:5173',
  'http://localhost:8081',
];

export function parseAllowedOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function getCorsOrigins(): string[] {
  const list = parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS);
  return list.length > 0 ? list : DEV_ORIGINS;
}
