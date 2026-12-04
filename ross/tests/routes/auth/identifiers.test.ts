import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import Fastify, {FastifyInstance} from 'fastify';
import {afterEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator/index';
import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';
import swaggerPlugin from '@/plugin/swagger';

import {AUTH_OPERATIONS} from '@/lib/config/auth-operations';
import {resolveConfig} from '@/lib/config/resolve';
import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';

import {registerAuthRoutes} from '@/routes/auth';

import {betterAuthConfig} from '@tests/helpers/auth-config';

vi.unmock('better-sqlite3');

describe('Auth Route API Identifiers & Policy Overrides', () => {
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

  async function buildTestApp(
    apis: Record<string, unknown> = {},
    delivery: 'cookie' | 'bearer' | 'both' = 'bearer',
  ) {
    const dir = mkdtempSync(join(tmpdir(), 'ross-auth-ids-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');

    const config = resolveConfig(
      {
        application: {
          name: 'Auth Identifier Test',
          baseURL: 'http://localhost:3000',
          logLevel: 'silent',
        },
        infrastructure: {
          database: {engine: 'sqlite', connection: {url: dbPath}},
        },
        integrations: {
          email: {provider: 'dummy'},
        },
        authentication: {
          ...betterAuthConfig,
          delivery,
          mfa: {enabled: true},
          apiKey: {enabled: true},
          jwt: {enabled: true},
          providers: {
            emailAndPassword: {
              enabled: true,
              requireEmailVerification: false,
            },
            social: {
              google: {clientId: 'gid', clientSecret: 'gsecret'},
            },
          },
        },
        rbac: {
          enabled: true,
          roleField: 'role',
          defaultRole: 'user',
          roles: {
            user: {description: 'Regular user'},
            admin: {description: 'Admin', includes: ['*']},
          },
        },
        data: {models: {}},
        apis: apis as Record<string, never>,
      },
      {mode: 'dev'},
    );

    await migrateDatabase(config);

    const registeredIdentifiers: Array<{
      method: string;
      url: string;
      apiIdentifier?: string;
    }> = [];

    const app = Fastify({logger: false});
    app.appConfig = config;
    app.addHook('onRoute', routeOptions => {
      if (routeOptions.url.startsWith('/auth')) {
        registeredIdentifiers.push({
          method: Array.isArray(routeOptions.method)
            ? routeOptions.method.join(',')
            : routeOptions.method,
          url: routeOptions.url,
          apiIdentifier: (routeOptions.config as {apiIdentifier?: string})
            ?.apiIdentifier,
        });
      }
    });

    registerErrorHandler(app);
    registerNotFoundHandler(app);
    await app.register(databasePlugin);
    await app.register(responsePlugin);
    await app.register(swaggerPlugin);
    await app.register(authPlugin);
    registerAuthRoutes(app, config);
    await app.ready();

    apps.push(app);
    return {app, registeredIdentifiers};
  }

  it('registers a unique 5-part apiIdentifier for every enabled auth route', async () => {
    const {registeredIdentifiers} = await buildTestApp();

    // Fastify also creates HEAD routes for GET routes; check unique GET/POST/PATCH/DELETE endpoints
    const nonHeadRoutes = registeredIdentifiers.filter(
      r => r.method !== 'HEAD',
    );
    expect(nonHeadRoutes).toHaveLength(AUTH_OPERATIONS.length);

    const expected = new Set(
      AUTH_OPERATIONS.map(def => `auth.v1.users.unknown.${def.operation}`),
    );
    for (const route of nonHeadRoutes) {
      expect(route.apiIdentifier).toBeDefined();
      expect(expected.has(route.apiIdentifier!)).toBe(true);
    }
    expect(new Set(nonHeadRoutes.map(r => r.apiIdentifier))).toEqual(expected);
  });

  it('skips route registration when apis.<authId>.enabled is false', async () => {
    const {app, registeredIdentifiers} = await buildTestApp({
      'auth.v1.users.unknown.register': {enabled: false},
    });

    expect(
      registeredIdentifiers.some(
        r => r.apiIdentifier === 'auth.v1.users.unknown.register',
      ),
    ).toBe(false);

    const res = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        name: 'Blocked User',
        email: 'blocked@example.com',
        password: 'password@123A',
      },
    });
    expect(res.statusCode).toBe(404);
  });

  it('enforces RBAC roles configured on an authenticated auth route via apis.<authId>.roles', async () => {
    const {app} = await buildTestApp({
      'auth.v1.users.unknown.me': {roles: ['admin']},
    });

    const registerRes = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        name: 'Regular User',
        email: 'regular@example.com',
        password: 'password@123A',
      },
    });
    expect(registerRes.statusCode).toBe(200);
    const token = registerRes.json().data.token as string;
    expect(token).toBeTruthy();

    const meRes = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });
    expect(meRes.statusCode).toBe(403);
    expect(meRes.json().message).toBe('Forbidden: Insufficient permissions');
  });

  it('skips all 36 auth routes when every auth identifier is disabled in apis', async () => {
    const disabledApis = Object.fromEntries(
      AUTH_OPERATIONS.map(def => [
        `auth.v1.users.unknown.${def.operation}`,
        {enabled: false},
      ]),
    );
    const {registeredIdentifiers} = await buildTestApp(disabledApis, 'cookie');
    expect(registeredIdentifiers).toEqual([]);
  });

  it('forwards auth instance and session errors through sendAuthError across auth routes', async () => {
    const {app} = await buildTestApp({
      'auth.v1.users.unknown.me': {authorization: false},
    });

    // Unauthenticated /auth/me with authorization override hits requireSession catch in me.ts
    const unauthMe = await app.inject({method: 'GET', url: '/auth/me'});
    expect(unauthMe.statusCode).toBe(401);

    // Register a user to obtain a valid bearer token
    const reg = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        name: 'Err User',
        email: 'err@example.com',
        password: 'password@123A',
      },
    });
    expect(reg.statusCode).toBe(200);
    const token = reg.json().data.token as string;
    const authHeader = {authorization: `Bearer ${token}`};

    // Stub each auth.api method (keeping getSession intact) so every route
    // passes requireSession and hits its catch (err) -> sendAuthError path
    const api = app.auth!.api as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const methodNames = [
      'listUserAccounts',
      'linkSocialAccount',
      'createApiKey',
      'listApiKeys',
      'requestEmailChangeEmailOTP',
      'signOut',
      'updateUser',
      'disableTwoFactor',
      'enableTwoFactor',
      'generateBackupCodes',
      'getTOTPURI',
      'changePassword',
      'listSessions',
      'revokeSession',
      'revokeSessions',
      'revokeOtherSessions',
    ];
    for (const name of methodNames) {
      vi.spyOn(api, name).mockRejectedValueOnce(new Error('boom'));
    }

    const calls: Array<{
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      {method: 'GET', url: '/auth/accounts'},
      {
        method: 'POST',
        url: '/auth/accounts/link',
        payload: {provider: 'google'},
      },
      {
        method: 'POST',
        url: '/auth/api-keys',
        payload: {},
      },
      {method: 'GET', url: '/auth/api-keys'},
      {
        method: 'POST',
        url: '/auth/email/change/request',
        payload: {newEmail: 'new@example.com'},
      },
      {method: 'POST', url: '/auth/logout'},
      {method: 'PATCH', url: '/auth/me', payload: {name: 'Updated'}},
      {method: 'POST', url: '/auth/mfa/disable', payload: {password: 'p'}},
      {method: 'POST', url: '/auth/mfa/enable', payload: {password: 'p'}},
      {
        method: 'POST',
        url: '/auth/mfa/backup-codes/generate',
        payload: {password: 'p'},
      },
      {method: 'POST', url: '/auth/mfa/totp/uri', payload: {password: 'p'}},
      {
        method: 'POST',
        url: '/auth/password/change',
        payload: {currentPassword: 'a', newPassword: 'b'},
      },
      {method: 'GET', url: '/auth/sessions'},
      {
        method: 'POST',
        url: '/auth/sessions/revoke',
        payload: {token: 'tok'},
      },
      {method: 'POST', url: '/auth/sessions/revoke-all'},
      {method: 'POST', url: '/auth/sessions/revoke-others'},
    ];

    for (const c of calls) {
      const res = await app.inject({
        method: c.method,
        url: c.url,
        headers: authHeader,
        ...(c.payload !== undefined ? {payload: c.payload} : {}),
      });
      expect(res.statusCode).toBe(500);
    }
  });
});
