import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import Fastify from 'fastify';
import {afterEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator/index';
import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';

import {resolveConfig} from '@/lib/config/resolve';

import {ResolvedAppConfig} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';
import {sqliteConfig} from '@tests/helpers/test-app';

vi.unmock('better-sqlite3');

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
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, {recursive: true, force: true});
    }
  });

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

  it('rejects authenticate when fastify.auth is not configured', async () => {
    const app = Fastify();
    app.appConfig = resolveConfig(
      {
        application: {name: 'test', logLevel: 'error'},
        docs: {
          openapi: {
            enabled: false,
            path: '/docs',
            info: {title: 'Test', description: 'Test', version: '1.0.0'},
          },
        },
        infrastructure: {database: sqliteConfig},
        data: {models: {}},
        authentication: betterAuthConfig,
      },
      {mode: 'dev'},
    );
    await app.register(authPlugin);

    app.get('/protected', async request => {
      await request.authenticate();
      return {ok: true};
    });

    await app.ready();
    expect(app.auth).toBeUndefined();

    const res = await app.inject({method: 'GET', url: '/protected'});
    expect(res.statusCode).toBe(500);
    expect(res.json().message).toBe('Authentication is not configured');
    await app.close();
  });

  it('resolves request.user for cookie and bearer sessions and rejects unauthenticated requests', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ross-auth-plugin-'));
    tempDirs.push(dir);
    const dbUrl = join(dir, 'auth.db');

    const appConfig = resolveConfig(
      {
        application: {name: 'test', logLevel: 'error'},
        docs: {
          openapi: {
            enabled: false,
            path: '/docs',
            info: {title: 'Test', description: 'Test', version: '1.0.0'},
          },
        },
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbUrl},
          },
        },
        data: {models: {}},
        authentication: betterAuthConfig,
        rbac: {
          enabled: true,
          roleField: 'role',
          defaultRole: 'viewer',
          roles: {
            admin: {},
            viewer: {},
          },
        },
      },
      {mode: 'dev'},
    );

    await migrateDatabase(appConfig);

    const app = Fastify();
    app.appConfig = appConfig;
    await app.register(databasePlugin);
    await app.register(authPlugin);

    app.get('/protected', async request => {
      await request.authenticate();
      return {user: request.user};
    });

    await app.ready();
    expect(app.auth).toBeDefined();

    // 1. Missing session -> 401
    const unauthRes = await app.inject({method: 'GET', url: '/protected'});
    expect(unauthRes.statusCode).toBe(401);

    // 2. Invalid bearer token -> 401
    const invalidRes = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {authorization: 'Bearer invalid-token'},
    });
    expect(invalidRes.statusCode).toBe(401);

    // Create real Better Auth user & session
    const signUp = await app.auth!.api.signUpEmail({
      body: {
        name: 'Alice',
        email: 'alice@example.com',
        password: 'supersecretpassword',
      },
      asResponse: true,
    });
    expect(signUp.status).toBe(200);
    const setCookie = signUp.headers.get('set-cookie');
    const cookiePair = setCookie?.split(';')[0];
    expect(cookiePair).toBeTruthy();

    const signUpJson = (await signUp.json()) as {
      token: string | null;
      user: {id: string; email: string};
    };

    // 3. Cookie session resolves request.user + defaultRole fallback
    const cookieRes = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {cookie: cookiePair!},
    });
    expect(cookieRes.statusCode).toBe(200);
    expect(cookieRes.json().user).toMatchObject({
      id: signUpJson.user.id,
      email: 'alice@example.com',
      role: 'viewer',
    });

    // 4. Bearer session resolves request.user
    const bearerRes = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {authorization: `Bearer ${signUpJson.token}`},
    });
    expect(bearerRes.statusCode).toBe(200);
    expect(bearerRes.json().user).toMatchObject({
      id: signUpJson.user.id,
      email: 'alice@example.com',
      role: 'viewer',
    });

    await app.close();
  });
});
