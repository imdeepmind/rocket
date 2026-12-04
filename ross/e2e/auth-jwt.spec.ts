import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {createE2EServer, E2EServer} from './helpers/server';

function buildConfig(dbFile: string): AppConfigInput {
  return {
    application: {
      name: 'Rocket E2E - JWT',
      baseURL: 'http://localhost:3000',
      logLevel: 'silent',
    },
    infrastructure: {
      database: {
        engine: 'sqlite',
        connection: {url: dbFile},
      },
    },
    integrations: {
      email: {
        provider: 'sendgrid',
        config: {
          apiKey: 'SG.e2e-test-key',
          fromEmail: 'noreply@example.com',
        },
      },
    },
    authentication: {
      enabled: true,
      secret: 'e2e-jwt-better-auth-secret-at-least-32-chars-long!',
      delivery: 'both',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
        },
      },
      jwt: {
        enabled: true,
        expirationTime: '15m',
        rotationInterval: '30d',
        gracePeriod: '7d',
      },
    },
    data: {
      models: {},
    },
  };
}

test.describe('JWT & JWKS E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('issues JWT via /auth/token, publishes JWKS via /auth/jwks, and authenticates via Bearer JWT', async () => {
    server = await createE2EServer(buildConfig('./e2e/.data/test-jwt-e2e.db'));

    const unauthToken = await server.request.get('/api/auth/token');
    expect(unauthToken.status()).toBe(401);

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'JWT E2E',
        email: 'jwt-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);
    const sessionToken = (await reg.json()).data.token as string;

    const tokenRes = await server.request.get('/api/auth/token', {
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(tokenRes.status()).toBe(200);
    const jwt = (await tokenRes.json()).data.token as string;
    expect(jwt.split('.')).toHaveLength(3);

    const payload = JSON.parse(
      Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payload.iss).toBe('http://localhost:3000');
    expect(payload.aud).toBe('http://localhost:3000');
    expect(payload.email).toBe('jwt-e2e@example.com');

    const jwksRes = await server.request.get('/api/auth/jwks');
    expect(jwksRes.status()).toBe(200);
    const keys = (await jwksRes.json()).data.keys as Array<
      Record<string, unknown>
    >;
    expect(keys.length).toBeGreaterThanOrEqual(1);
    expect(keys[0].d).toBeUndefined();

    const meWithJwt = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${jwt}`},
    });
    expect(meWithJwt.status()).toBe(200);
    expect((await meWithJwt.json()).data.user.email).toBe(
      'jwt-e2e@example.com',
    );
  });
});
