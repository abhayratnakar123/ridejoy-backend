import { Transform } from 'class-transformer';

/**
 * Trims and lowercases an incoming email before validation runs.
 *
 * Postgres compares `varchar` case-sensitively, so `Foo@Bar.com` and
 * `foo@bar.com` were two different rows as far as every `where: { email }`
 * lookup was concerned — a user who signed up with any capitalisation could
 * not log in, reset a password, or receive an OTP unless they reproduced that
 * capitalisation exactly. Normalising at the edge means only one form ever
 * reaches the database.
 *
 * The local part of an address is technically case-sensitive per RFC 5321, but
 * no mail provider in practice treats it that way, and every consumer-facing
 * product normalises. Non-string values pass through untouched so `@IsEmail`
 * still produces the validation error rather than this transform throwing.
 */
export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );
