import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import Fastify, {FastifyInstance} from 'fastify';
import {afterEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator/index';
import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';

import {buildInjectedAuthModels} from '@/lib/auth/better-auth/models';
import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';

import {registerAuthRoutes} from '@/routes/auth';

import {validateConfig} from '@/validators/config';

import {buildEnabledAuth} from '@tests/helpers/auth-config';

vi.unmock('better-sqlite3');

describe('JWT & JWKS Plugin & Routes', () => {
  const tempDirs: string[] = [];
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, {recursive: true, force: true});
    }
  });

  async function buildTestServer(options?: {
    jwtEnabled?: boolean;
    expirationTime?: string;
    rotationInterval?: string;
    gracePeriod?: string;
    delivery?: 'cookie' | 'bearer' | 'both';
    withAuth?: boolean;
  }) {
    const dir = mkdtempSync(join(tmpdir(), 'ross-jwt-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');
    const jwtEnabled = options?.jwtEnabled ?? true;

    const config = buildEnabledAuth(
      {
        delivery: options?.delivery ?? 'both',
        providers: {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
          },
        },
        jwt: {
          enabled: jwtEnabled,
          ...(options?.expirationTime
            ? {expirationTime: options.expirationTime}
            : {}),
          ...(options?.rotationInterval
            ? {rotationInterval: options.rotationInterval}
            : {}),
          ...(options?.gracePeriod ? {gracePeriod: options.gracePeriod} : {}),
        },
      },
      {
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbPath},
          },
        },
      },
    );

    await migrateDatabase(config);

    const app = Fastify({logger: false});
    apps.push(app);
    app.decorate('appConfig', config);

    await app.register(databasePlugin);
    await app.register(responsePlugin);
    if (options?.withAuth !== false) {
      await app.register(authPlugin);
    }
    registerErrorHandler(app);
    registerNotFoundHandler(app);
    await app.register(
      async instance => {
        registerAuthRoutes(instance, config);
      },
      {prefix: '/api'},
    );
    await app.ready();

    return {app, config};
  }

  it('injects jwks model only when authentication.jwt.enabled is true', () => {
    const enabledConfig = buildEnabledAuth({jwt: {enabled: true}});
    const disabledConfig = buildEnabledAuth({jwt: {enabled: false}});

    const enabledModels = buildInjectedAuthModels({
      authentication: enabledConfig.authentication as Extract<
        typeof enabledConfig.authentication,
        {enabled: true}
      >,
    });
    const disabledModels = buildInjectedAuthModels({
      authentication: disabledConfig.authentication as Extract<
        typeof disabledConfig.authentication,
        {enabled: true}
      >,
    });

    expect(enabledModels.jwks).toBeDefined();
    expect(enabledModels.jwks.disableModelAPIs).toBe(true);
    expect(enabledModels.jwks.fields.privateKey.secret).toBe(true);
    expect(disabledModels.jwks).toBeUndefined();
  });

  it('validates authentication.jwt schema options and rejects invalid durations', () => {
    const valid = buildEnabledAuth(
      {
        jwt: {
          enabled: true,
          expirationTime: '15m',
          rotationInterval: '30d',
          gracePeriod: '7d',
        },
      },
      {
        integrations: {
          email: {
            provider: 'sendgrid',
            config: {apiKey: 'SG.test', fromEmail: 'noreply@example.com'},
          },
        },
      },
    );
    expect(() => validateConfig(valid)).not.toThrow();

    const invalid = buildEnabledAuth({
      jwt: {
        enabled: true,
        expirationTime: 'not-a-duration',
      },
    });
    expect(() => validateConfig(invalid)).toThrow(/expirationTime/);
  });

  it('does not register /api/auth/token or /api/auth/jwks when jwt is disabled', async () => {
    const {app} = await buildTestServer({jwtEnabled: false});

    const tokenRes = await app.inject({method: 'GET', url: '/api/auth/token'});
    const jwksRes = await app.inject({method: 'GET', url: '/api/auth/jwks'});

    expect(tokenRes.statusCode).toBe(404);
    expect(jwksRes.statusCode).toBe(404);
  });

  it('issues JWT via /auth/token, exposes public JWKS via /auth/jwks, and authenticates Bearer JWT', async () => {
    const {app, config} = await buildTestServer({
      expirationTime: '15m',
      rotationInterval: '30d',
      gracePeriod: '7d',
    });

    // Unauthenticated /auth/token returns 401
    const unauthToken = await app.inject({
      method: 'GET',
      url: '/api/auth/token',
    });
    expect(unauthToken.statusCode).toBe(401);

    // Register user to obtain session token
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'JWT User',
        email: 'jwt@example.com',
        password: 'password123',
      },
    });
    expect(regRes.statusCode).toBe(200);
    const sessionToken = regRes.json().data.token as string;

    // Issue JWT
    const tokenRes = await app.inject({
      method: 'GET',
      url: '/api/auth/token',
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(tokenRes.statusCode).toBe(200);
    const jwtToken = tokenRes.json().data.token as string;
    expect(jwtToken.split('.')).toHaveLength(3);

    const payloadJson = JSON.parse(
      Buffer.from(jwtToken.split('.')[1], 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payloadJson.iss).toBe(config.application.baseURL);
    expect(payloadJson.aud).toBe(config.application.baseURL);
    expect(payloadJson.email).toBe('jwt@example.com');

    // Public JWKS
    const jwksRes = await app.inject({method: 'GET', url: '/api/auth/jwks'});
    expect(jwksRes.statusCode).toBe(200);
    const keys = jwksRes.json().data.keys as Array<Record<string, unknown>>;
    expect(keys.length).toBeGreaterThanOrEqual(1);
    expect(keys[0].kty).toBeDefined();
    expect(keys[0].d).toBeUndefined();

    // Authenticate via Bearer JWT on /api/auth/me
    const meWithJwt = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${jwtToken}`},
    });
    expect(meWithJwt.statusCode).toBe(200);
    expect(meWithJwt.json().data.user.email).toBe('jwt@example.com');

    // Invalid JWT rejected with 401
    const meInvalidJwt = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: 'Bearer invalid.jwt.token'},
    });
    expect(meInvalidJwt.statusCode).toBe(401);

    // verifyJWT returning payload without email or null payload
    const authApi = app.auth!.api as unknown as {
      verifyJWT: (opts: {
        body: {token: string};
      }) => Promise<{payload: Record<string, unknown> | null}>;
      getToken: () => Promise<unknown>;
    };
    const origVerify = authApi.verifyJWT;
    authApi.verifyJWT = async () => ({payload: {sub: 'u-no-email'}});
    const meNoEmail = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${jwtToken}`},
    });
    expect(meNoEmail.statusCode).toBe(200);
    expect(meNoEmail.json().data.user.id).toBe('u-no-email');

    authApi.verifyJWT = async () => ({payload: null});
    const meNullPayload = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${jwtToken}`},
    });
    expect(meNullPayload.statusCode).toBe(401);
    authApi.verifyJWT = origVerify;

    // getToken throwing returns 500 via sendAuthError
    authApi.getToken = async () => {
      throw new Error('getToken failed');
    };
    const tokenErrRes = await app.inject({
      method: 'GET',
      url: '/api/auth/token',
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(tokenErrRes.statusCode).toBe(500);
  });

  it('returns 500 when app.auth is missing on /auth/token and /auth/jwks', async () => {
    const {app} = await buildTestServer({withAuth: false});

    const jwksRes = await app.inject({method: 'GET', url: '/api/auth/jwks'});
    expect(jwksRes.statusCode).toBe(500);

    const tokenRes = await app.inject({
      method: 'GET',
      url: '/api/auth/token',
    });
    // preValidation runs first and returns 401 when authenticate fails without app.auth
    expect(tokenRes.statusCode).toBe(401);
  });
});
