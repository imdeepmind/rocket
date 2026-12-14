import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {createE2EServer, E2EServer} from './helpers/server';

function buildConfig(dbFile: string): AppConfigInput {
  return {
    application: {
      name: 'Rocket E2E - API Keys',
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
      secret: 'e2e-apikeys-better-auth-secret-at-least-32-chars!',
      delivery: 'both',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
        },
      },
      apiKey: {
        enabled: true,
        prefix: 'e2e_',
        defaultExpiresIn: '7d',
      },
    },
    data: {
      models: {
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
      },
    },
  };
}

test.describe('API Key E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('creates, lists, gets, authenticates via x-api-key, disables, and deletes API keys', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-api-keys-e2e.db'),
    );

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'API Key E2E',
        email: 'apikey-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);
    const token = (await reg.json()).data.token as string;

    const createRes = await server.request.post('/api/auth/api-keys', {
      headers: {authorization: `Bearer ${token}`},
      data: {name: 'E2E Key'},
    });
    expect(createRes.status()).toBe(200);
    const created = (await createRes.json()).data as {id: string; key: string};
    expect(created.key.startsWith('e2e_')).toBe(true);

    // Authenticate via x-api-key
    const meWithKey = await server.request.get('/api/auth/me', {
      headers: {'x-api-key': created.key},
    });
    expect(meWithKey.status()).toBe(200);
    expect((await meWithKey.json()).data.user.email).toBe(
      'apikey-e2e@example.com',
    );

    // List and get do not return key hash
    const listRes = await server.request.get('/api/auth/api-keys', {
      headers: {authorization: `Bearer ${token}`},
    });
    expect(listRes.status()).toBe(200);
    expect((await listRes.json()).data.apiKeys[0].key).toBeUndefined();

    const getRes = await server.request.get(
      `/api/auth/api-keys/${created.id}`,
      {
        headers: {authorization: `Bearer ${token}`},
      },
    );
    expect(getRes.status()).toBe(200);
    expect((await getRes.json()).data.key).toBeUndefined();

    // Disable key -> x-api-key rejected
    const disableRes = await server.request.patch(
      `/api/auth/api-keys/${created.id}`,
      {
        headers: {authorization: `Bearer ${token}`},
        data: {enabled: false},
      },
    );
    expect(disableRes.status()).toBe(200);

    const meDisabled = await server.request.get('/api/auth/me', {
      headers: {'x-api-key': created.key},
    });
    expect(meDisabled.status()).toBe(401);

    // Delete key
    const deleteRes = await server.request.delete(
      `/api/auth/api-keys/${created.id}`,
      {
        headers: {authorization: `Bearer ${token}`},
        data: {},
      },
    );
    expect(deleteRes.status()).toBe(200);
    expect((await deleteRes.json()).data.success).toBe(true);
  });

  test('re-enables key, rejects deleted/invalid keys, accesses protected CRUD routes, and isolates across users', async () => {
    const cfg = buildConfig('./e2e/.data/test-api-keys-crud-e2e.db');
    cfg.apis = {
      'model.v1.items.unknown.insert': {authorization: true},
      'model.v1.items.unknown.getAll': {authorization: true},
    };
    server = await createE2EServer(cfg);

    // User A registers and creates key
    const regA = await server.request.post('/api/auth/register', {
      data: {
        name: 'User A',
        email: 'usera-key@example.com',
        password: 'password123',
      },
    });
    expect(regA.status()).toBe(200);
    const tokenA = (await regA.json()).data.token as string;

    const createA = await server.request.post('/api/auth/api-keys', {
      headers: {authorization: `Bearer ${tokenA}`},
      data: {name: 'Initial Key'},
    });
    expect(createA.status()).toBe(200);
    const keyA = (await createA.json()).data as {id: string; key: string};

    // Disable then re-enable with updated name
    const disableRes = await server.request.patch(
      `/api/auth/api-keys/${keyA.id}`,
      {
        headers: {authorization: `Bearer ${tokenA}`},
        data: {name: 'Renamed Key', enabled: false},
      },
    );
    expect(disableRes.status()).toBe(200);
    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {'x-api-key': keyA.key},
        })
      ).status(),
    ).toBe(401);

    const reenableRes = await server.request.patch(
      `/api/auth/api-keys/${keyA.id}`,
      {
        headers: {authorization: `Bearer ${tokenA}`},
        data: {name: 'Re-enabled Key', enabled: true},
      },
    );
    expect(reenableRes.status()).toBe(200);

    const getUpdated = await server.request.get(
      `/api/auth/api-keys/${keyA.id}`,
      {
        headers: {authorization: `Bearer ${tokenA}`},
      },
    );
    expect(getUpdated.status()).toBe(200);
    const updatedBody = (await getUpdated.json()).data as {
      name: string;
      enabled: boolean;
    };
    expect(updatedBody.name).toBe('Re-enabled Key');
    expect(updatedBody.enabled).toBe(true);

    // Authenticate protected CRUD routes using x-api-key
    const createItem = await server.request.post('/api/v1/items/', {
      headers: {'x-api-key': keyA.key},
      data: {title: 'Created with API Key'},
    });
    expect(createItem.status()).toBe(201);

    const listItems = await server.request.get('/api/v1/items/', {
      headers: {'x-api-key': keyA.key},
    });
    expect(listItems.status()).toBe(200);

    // User B cannot get, update, or delete User A's API key
    const regB = await server.request.post('/api/auth/register', {
      data: {
        name: 'User B',
        email: 'userb-key@example.com',
        password: 'password123',
      },
    });
    expect(regB.status()).toBe(200);
    const tokenB = (await regB.json()).data.token as string;

    expect(
      (
        await server.request.get(`/api/auth/api-keys/${keyA.id}`, {
          headers: {authorization: `Bearer ${tokenB}`},
        })
      ).status(),
    ).toBeGreaterThanOrEqual(400);

    expect(
      (
        await server.request.patch(`/api/auth/api-keys/${keyA.id}`, {
          headers: {authorization: `Bearer ${tokenB}`},
          data: {name: 'Hijacked'},
        })
      ).status(),
    ).toBeGreaterThanOrEqual(400);

    expect(
      (
        await server.request.delete(`/api/auth/api-keys/${keyA.id}`, {
          headers: {authorization: `Bearer ${tokenB}`},
          data: {},
        })
      ).status(),
    ).toBeGreaterThanOrEqual(400);

    // Delete key -> x-api-key immediately returns 401; invalid key also returns 401
    const delA = await server.request.delete(`/api/auth/api-keys/${keyA.id}`, {
      headers: {authorization: `Bearer ${tokenA}`},
      data: {},
    });
    expect(delA.status()).toBe(200);

    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {'x-api-key': keyA.key},
        })
      ).status(),
    ).toBe(401);

    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {'x-api-key': 'e2e_invalid_key_12345'},
        })
      ).status(),
    ).toBe(401);
  });
});
