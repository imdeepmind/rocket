import {createPublicKey, verify, type JsonWebKey} from 'node:crypto';

import {expect, request as playwrightRequest, test} from '@playwright/test';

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

  test('verifies JWT signature via JWKS, accesses protected CRUD routes, supports cookie-to-JWT, and rejects tampered JWTs', async () => {
    const cfg = buildConfig('./e2e/.data/test-jwt-verify-e2e.db');
    cfg.data!.models = {
      items: {
        fields: {
          id: {
            type: 'integer',
            primaryKey: true,
            autoIncrement: true,
            nullable: false,
          },
          title: {type: 'string', nullable: false},
        },
      },
    };
    cfg.apis = {
      'model.v1.items.unknown.insert': {authorization: true},
      'model.v1.items.unknown.getAll': {authorization: true},
    };
    server = await createE2EServer(cfg);

    // Register & login via cookie session (Playwright APIRequestContext stores cookies)
    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'JWT Cookie User',
        email: 'jwt-cookie@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);

    // Obtain JWT using cookie session (no Authorization header)
    const tokenRes = await server.request.get('/api/auth/token');
    expect(tokenRes.status()).toBe(200);
    const jwt = (await tokenRes.json()).data.token as string;
    const [headerB64, payloadB64, sigB64] = jwt.split('.');

    // Cryptographically verify JWT signature against /api/auth/jwks
    const header = JSON.parse(
      Buffer.from(headerB64, 'base64url').toString('utf8'),
    ) as {kid?: string};
    const jwksRes = await server.request.get('/api/auth/jwks');
    expect(jwksRes.status()).toBe(200);
    const keys = (await jwksRes.json()).data.keys as Array<
      Record<string, unknown>
    >;
    const matchingKey =
      keys.find(k => (header.kid ? k.kid === header.kid : true)) ?? keys[0];
    expect(matchingKey).toBeDefined();

    const publicKey = createPublicKey({
      key: matchingKey as JsonWebKey,
      format: 'jwk',
    });
    const isValidSig = verify(
      matchingKey.kty === 'OKP' ? null : 'sha256',
      Buffer.from(`${headerB64}.${payloadB64}`),
      publicKey,
      Buffer.from(sigB64, 'base64url'),
    );
    expect(isValidSig).toBe(true);

    // Authenticate protected CRUD routes & reject tampered JWT in a fresh cookie-free context
    const jwtClient = await playwrightRequest.newContext({
      baseURL: server.baseURL,
    });
    try {
      const postItem = await jwtClient.post('/api/v1/items/', {
        headers: {authorization: `Bearer ${jwt}`},
        data: {title: 'JWT Item'},
      });
      expect(postItem.status()).toBe(201);

      const getItems = await jwtClient.get('/api/v1/items/', {
        headers: {authorization: `Bearer ${jwt}`},
      });
      expect(getItems.status()).toBe(200);

      // Tampered JWT rejected on /api/auth/me and protected CRUD route
      const tamperedJwt = `${headerB64}.${payloadB64}.tampered-signature`;
      expect(
        (
          await jwtClient.get('/api/auth/me', {
            headers: {authorization: `Bearer ${tamperedJwt}`},
          })
        ).status(),
      ).toBe(401);
      expect(
        (
          await jwtClient.get('/api/v1/items/', {
            headers: {authorization: `Bearer ${tamperedJwt}`},
          })
        ).status(),
      ).toBe(401);
    } finally {
      await jwtClient.dispose();
    }
  });
});
