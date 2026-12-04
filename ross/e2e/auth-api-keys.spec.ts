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
});
