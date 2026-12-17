/**
 * Adapt ROSS's unified `ICache` backend into Better Auth's `SecondaryStorage`
 * contract for sessions, verification/OTP tokens, and auth rate limiting.
 */
export function createSecondaryStorage(cache) {
    return {
        get: (key) => cache.get(key),
        set: (key, value, ttl) => cache.set(key, value, ttl),
        delete: (key) => cache.delete(key),
        getAndDelete: (key) => cache.getAndDelete(key),
        increment: (key, ttl) => cache.increment(key, ttl),
    };
}
//# sourceMappingURL=secondary-storage.js.map