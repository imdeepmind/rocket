import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import Fastify, {FastifyInstance} from 'fastify';
import {afterEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator/index';
import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';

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

  async function buildTestApp(apis: Record<string, unknown> = {}) {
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
          delivery: 'bearer',
          mfa: {enabled: true},
          apiKey: {enabled: true},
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
});
