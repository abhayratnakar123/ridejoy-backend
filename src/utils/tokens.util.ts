import { randomBytes } from 'crypto';

/**
 * Generate a random token
 * @param bytes Number of bytes to generate (default: 32 for 256-bit)
 * @returns Base64url-encoded random string
 */
export function generateRandomToken(bytes: number = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Generate a 6-digit OTP code
 */
export function generateOtpCode(): string {
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  return code;
}

// Uppercase, unambiguous alphabet — no 0/O, 1/I/L — so codes are easy to read
// aloud and type. 31 symbols; an 8-char code is ~2.5e11 possibilities.
const REFERRAL_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * Generate a human-friendly referral code (default 8 chars). Not a secret —
 * these are meant to be shared — so readability wins over entropy. Callers must
 * still confirm uniqueness against the DB before persisting.
 */
export function generateReferralCode(length: number = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
  }
  return out;
}
