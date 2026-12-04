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

import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';

import {registerAuthRoutes} from '@/routes/auth';

import {buildEnabledAuth} from '@tests/helpers/auth-config';

vi.unmock('better-sqlite3');

describe('API Key Plugin & Routes', () => {
  const tempDirs: string[] = [];
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    vi.useRealTimers();
    while (apps.length > 0) {
      await apps.pop()!.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, {recursive: true, force: true});
    }
  });

  async function buildTestServer(options?: {
    apiKeyEnabled?: boolean;
    withSwagger?: boolean;
  }) {
    const dir = mkdtempSync(join(tmpdir(), 'ross-apikeys-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');
    const apiKeyEnabled = options?.apiKeyEnabled ?? true;

    const config = buildEnabledAuth(
      {
        delivery: 'both',
        providers: {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
          },
        },
        apiKey: {
          enabled: apiKeyEnabled,
          prefix: 'ross_',
          defaultExpiresIn: '7d',
        },
      },
      {
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbPath},
          },
        },
        docs: {
          openapi: {
            enabled: options?.withSwagger ?? false,
            path: '/docs',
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
    await app.register(authPlugin);
    if (options?.withSwagger) {
      await app.register(swaggerPlugin);
    }
    registerErrorHandler(app);
    registerNotFoundHandler(app);

    await app.register(
      async scoped => {
        registerAuthRoutes(scoped, config);
      },
      {prefix: '/api'},
    );

    await app.ready();
    return {app};
  }

  it('skips API key routes when apiKey.enabled is false and requires auth when enabled', async () => {
    const disabled = await buildTestServer({apiKeyEnabled: false});
    const notFoundRes = await disabled.app.inject({
      method: 'GET',
      url: '/api/auth/api-keys',
    });
    expect(notFoundRes.statusCode).toBe(404);

    const enabled = await buildTestServer({apiKeyEnabled: true});
    for (const [method, url, payload] of [
      ['POST', '/api/auth/api-keys', {name: 'test'}],
      ['GET', '/api/auth/api-keys', undefined],
      ['GET', '/api/auth/api-keys/missing', undefined],
      ['PATCH', '/api/auth/api-keys/missing', {enabled: false}],
      ['DELETE', '/api/auth/api-keys/missing', undefined],
    ] as const) {
      const res = await enabled.app.inject({
        method,
        url,
        ...(payload ? {payload} : {}),
      });
      expect(res.statusCode).toBe(401);
    }
  });

  it('creates, lists, gets, updates, expires, resolves x-api-key to session.user, and deletes API keys', async () => {
    vi.useFakeTimers({
      now: new Date('2026-01-01T00:00:00.000Z'),
      toFake: ['Date'],
    });

    const {app} = await buildTestServer();

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Key Owner',
        email: 'keys@example.com',
        password: 'password123',
      },
    });
    const sessionToken = reg.json().data.token as string;

    // 1. Create API key with no body (default prefix + defaultExpiresIn)
    const defaultCreate = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(defaultCreate.statusCode).toBe(200);
    const defaultKey = defaultCreate.json().data as {
      id: string;
      key: string;
    };
    expect(defaultKey.key.startsWith('ross_')).toBe(true);

    // 2. Create API key with custom name, metadata, and 60s expiry
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: {authorization: `Bearer ${sessionToken}`},
      payload: {
        name: 'Short Lived Key',
        expiresIn: 60,
        metadata: {env: 'test'},
      },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json().data as {
      id: string;
      key: string;
      name: string;
    };
    expect(created.key.startsWith('ross_')).toBe(true);
    expect(created.name).toBe('Short Lived Key');

    // 3. x-api-key resolves to session.user via getSession
    const meWithKey = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {'x-api-key': created.key},
    });
    expect(meWithKey.statusCode).toBe(200);
    expect(meWithKey.json().data.user.email).toBe('keys@example.com');

    // 4. List & get never return the secret key/hash
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/auth/api-keys',
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(listRes.statusCode).toBe(200);
    const keys = listRes.json().data.apiKeys as Array<Record<string, unknown>>;
    expect(keys.length).toBe(2);
    for (const entry of keys) {
      expect(entry.key).toBeUndefined();
    }

    const getRes = await app.inject({
      method: 'GET',
      url: `/api/auth/api-keys/${created.id}`,
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.id).toBe(created.id);
    expect(getRes.json().data.key).toBeUndefined();

    // Missing key ID returns 404
    const getMissing = await app.inject({
      method: 'GET',
      url: '/api/auth/api-keys/nonexistent-id',
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(getMissing.statusCode).toBe(404);

    // 5. Disable key via PATCH -> x-api-key rejected
    const disableRes = await app.inject({
      method: 'PATCH',
      url: `/api/auth/api-keys/${created.id}`,
      headers: {authorization: `Bearer ${sessionToken}`},
      payload: {enabled: false, name: 'Disabled Key'},
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().data.enabled).toBe(false);

    const meDisabled = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {'x-api-key': created.key},
    });
    expect(meDisabled.statusCode).toBe(401);

    // Re-enable key, then advance clock past 60s expiry -> rejected
    await app.inject({
      method: 'PATCH',
      url: `/api/auth/api-keys/${created.id}`,
      headers: {authorization: `Bearer ${sessionToken}`},
      payload: {enabled: true},
    });
    vi.advanceTimersByTime(65_000);

    const meExpired = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {'x-api-key': created.key},
    });
    expect(meExpired.statusCode).toBe(401);

    // 6. Delete key -> x-api-key rejected
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/auth/api-keys/${defaultKey.id}`,
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().data.success).toBe(true);

    const meDeleted = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {'x-api-key': defaultKey.key},
    });
    expect(meDeleted.statusCode).toBe(401);

    // Error mapping on update/delete nonexistent key
    const updateMissing = await app.inject({
      method: 'PATCH',
      url: '/api/auth/api-keys/nonexistent-id',
      headers: {authorization: `Bearer ${sessionToken}`},
      payload: {name: 'Nope'},
    });
    expect(updateMissing.statusCode).toBe(404);

    const deleteMissing = await app.inject({
      method: 'DELETE',
      url: '/api/auth/api-keys/nonexistent-id',
      headers: {authorization: `Bearer ${sessionToken}`},
    });
    expect(deleteMissing.statusCode).toBe(404);
  });

  it('publishes OpenAPI schemas for all API key routes', async () => {
    const {app} = await buildTestServer({withSwagger: true});
    const spec = app.swagger();

    expect(spec.paths?.['/api/auth/api-keys']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/api-keys']?.get).toBeDefined();
    expect(spec.paths?.['/api/auth/api-keys/{id}']?.get).toBeDefined();
    expect(spec.paths?.['/api/auth/api-keys/{id}']?.patch).toBeDefined();
    expect(spec.paths?.['/api/auth/api-keys/{id}']?.delete).toBeDefined();
  });
});
