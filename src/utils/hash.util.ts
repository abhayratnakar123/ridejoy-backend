import { createHash } from 'crypto';

/**
 * SHA-256 hash helper for token hashing
 */
export function sha256(data: string): string {
  return createHash('sha256').update(data).digest('hex');
}
