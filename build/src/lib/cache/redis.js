import Redis from 'ioredis';
import { decodeCacheValue, encodeCacheValue } from './codec.js';
/**
 * Create a Redis-backed cache.
 */
export function createRedisCache(config, options = {}) {
    const { logger } = options;
    const redis = new Redis(config.connection.url, {
        connectTimeout: config.timeout,
        retryStrategy: times => Math.min(times * 50, 2000),
        maxRetriesPerRequest: 3,
    });
    redis.on('error', err => {
        logger?.error(`Redis connection error: ${err.message}`);
    });
    redis.on('connect', () => {
        logger?.info('Redis connection established');
    });
    redis.on('ready', () => {
        logger?.info('Redis client ready');
    });
    return {
        async get(key) {
            return decodeCacheValue(await redis.get(key));
        },
        async set(key, value, ttlSeconds) {
            const encoded = encodeCacheValue(value);
            if (ttlSeconds) {
                await redis.set(key, encoded, 'EX', ttlSeconds);
            }
            else {
                await redis.set(key, encoded);
            }
        },
        async getAndDelete(key) {
            const results = await redis.multi().get(key).del(key).exec();
            const raw = results?.[0]?.[1];
            return decodeCacheValue(raw);
        },
        async increment(key, ttlSeconds) {
            const count = await redis.eval("local c = redis.call('INCR', KEYS[1]); if c == 1 and tonumber(ARGV[1]) > 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; return c;", 1, key, ttlSeconds);
            return Number(count);
        },
        async delete(key) {
            await redis.del(key);
        },
        async has(key) {
            const exists = await redis.exists(key);
            return exists > 0;
        },
        async clear() {
            await redis.flushdb();
        },
        async ping() {
            await redis.ping();
        },
        async close() {
            logger?.info('Closing Redis connection...');
            await redis.quit();
            logger?.info('Redis connection closed.');
        },
        raw: redis,
    };
}
//# sourceMappingURL=redis.js.map