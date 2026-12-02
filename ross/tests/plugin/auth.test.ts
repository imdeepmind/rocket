import Fastify from 'fastify';
import {describe, expect, it} from 'vitest';

import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';

import {ResolvedAppConfig} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';
import {sqliteConfig} from '@tests/helpers/test-app';

const baseFixture = (
  authentication: ResolvedAppConfig['authentication'],
): ResolvedAppConfig =>
  ({
    application: {name: 'test', logLevel: 'error'},
    docs: {
      openapi: {
        enabled: false,
        path: '/docs',
        info: {title: 'Test', description: 'Test', version: '1.0.0'},
      },
    },
    infrastructure: {
      database: sqliteConfig,
    },
    data: {models: {}},
    authentication,
  }) as unknown as ResolvedAppConfig;

describe('Auth Plugin', () => {
  it('does not decorate auth and rejects authenticate when authentication is disabled', async () => {
    const app = Fastify();
    app.appConfig = baseFixture({enabled: false});
    await app.register(databasePlugin);
    await app.register(authPlugin);

    app.get('/protected', async request => {
      await request.authenticate();
      return {ok: true};
    });

    await app.ready();

    expect(app.auth).toBeUndefined();

    const res = await app.inject({method: 'GET', url: '/protected'});
    expect(res.statusCode).toBe(500);
    await app.close();
  });

  it('decorates fastify.auth when authentication is enabled and db is present', async () => {
    const app = Fastify();
    app.appConfig = baseFixture({
      enabled: true,
      secret: betterAuthConfig.secret!,
      baseURL: betterAuthConfig.baseURL!,
      trustedOrigins: [],
      delivery: 'cookie',
      session: {
        expiresIn: '7d',
        updateAge: '1d',
        storeInDatabase: true,
        cookie: {
          secure: false,
          httpOnly: true,
          sameSite: 'lax',
        },
      },
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
          minPasswordLength: 8,
          maxPasswordLength: 128,
          otpExpiresIn: '5m',
        },
        social: {},
      },
      apiKey: {enabled: false},
      mfa: {enabled: false, otpPeriod: '5m'},
      rateLimit: {enabled: false, window: 60, max: 100},
    });
    await app.register(databasePlugin);
    await app.register(authPlugin);

    app.get('/protected', async request => {
      await request.authenticate();
      return {ok: true};
    });

    await app.ready();

    expect(app.auth).toBeDefined();

    const res = await app.inject({method: 'GET', url: '/protected'});
    expect(res.statusCode).toBe(500);
    await app.close();
  });
});
