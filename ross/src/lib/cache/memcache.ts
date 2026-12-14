import {Client} from 'memjs';

import {CacheOptions, ICache} from '@/interfaces/cache';
import {ResolvedCacheConfig} from '@/interfaces/config';

import {decodeCacheValue, encodeCacheValue} from './codec';

type MemcachedCacheConfig = Extract<ResolvedCacheConfig, {engine: 'memcached'}>;

/** Remove the optional URI scheme accepted by the config schema. */
function normalizeServers(url: string): string {
  return url.replace(/^memcached:\/\//, '');
}

/**
 * Create a Memcached-backed cache using memjs.
 *
 * memjs expects timeouts in seconds while the framework config uses
 * milliseconds.
 */
export function createMemcacheCache(
  config: MemcachedCacheConfig,
  options: CacheOptions = {},
): ICache {
  const {logger} = options;
  const servers = normalizeServers(config.connection.url);
  const timeoutSeconds = config.timeout / 1000;

  const client = Client.create(servers, {
    timeout: timeoutSeconds,
    conntimeout: timeoutSeconds,
    logger: {
      log: (...args: unknown[]) => {
        logger?.error(`Memcached: ${args.map(String).join(' ')}`);
      },
    },
  });

  logger?.info(`Memcached client created for ${servers}`);

  return {
    async get<T>(key: string) {
      const {value} = await client.get(key);
      return decodeCacheValue<T>(value);
    },
    async set<T>(key: string, value: T, ttlSeconds?: number) {
      const encoded = encodeCacheValue(value);

      if (ttlSeconds) {
        await client.set(key, encoded, {expires: ttlSeconds});
      } else {
        await client.set(key, encoded);
      }
    },
    async getAndDelete<T>(key: string) {
      const {value} = await client.get(key);
      if (value !== null) {
        await client.delete(key);
      }
      return decodeCacheValue<T>(value);
    },
    async increment(key: string, ttlSeconds: number) {
      const {value} = await client.get(key);
      const existing = decodeCacheValue<{count: number; expiresAt: number}>(
        value,
      );
      const now = Date.now();
      const entry =
        !existing || existing.expiresAt <= now
          ? {count: 1, expiresAt: now + ttlSeconds * 1000}
          : {count: existing.count + 1, expiresAt: existing.expiresAt};
      const remainingTtl = Math.max(
        1,
        Math.ceil((entry.expiresAt - now) / 1000),
      );
      await client.set(key, encodeCacheValue(entry), {expires: remainingTtl});
      return entry.count;
    },
    async delete(key: string) {
      await client.delete(key);
    },
    async has(key: string) {
      const {value} = await client.get(key);
      return value !== null;
    },
    async clear() {
      await client.flush();
    },
    async ping() {
      await client.get('__healthcheck_probe__');
    },
    async close() {
      logger?.info('Closing Memcached connection...');
      client.quit();
      logger?.info('Memcached connection closed.');
    },
    raw: client,
  };
}
