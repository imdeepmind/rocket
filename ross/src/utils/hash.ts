import crypto from 'crypto';

/**
 * Computes a deterministic SHA-256 hex digest (used for high-entropy tokens).
 */
export function sha256(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}
