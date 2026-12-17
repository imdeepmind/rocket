import { SecondaryStorage } from 'better-auth';
import { ICache } from '../../../interfaces/cache.js';
/**
 * Adapt ROSS's unified `ICache` backend into Better Auth's `SecondaryStorage`
 * contract for sessions, verification/OTP tokens, and auth rate limiting.
 */
export declare function createSecondaryStorage(cache: ICache): SecondaryStorage;
