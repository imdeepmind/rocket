import {SecondaryStorage} from 'better-auth';

import {ICache} from '@/interfaces/cache';

/**
 * Adapt ROSS's unified `ICache` backend into Better Auth's `SecondaryStorage`
 * contract for sessions, verification/OTP tokens, and auth rate limiting.
 */
export function createSecondaryStorage(cache: ICache): SecondaryStorage {
  return {
    get: (key: string) => cache.get<string>(key),
    set: (key: string, value: string, ttl?: number) =>
      cache.set(key, value, ttl),
    delete: (key: string) => cache.delete(key),
    getAndDelete: (key: string) => cache.getAndDelete<string>(key),
    increment: (key: string, ttl: number) => cache.increment(key, ttl),
  };
}
