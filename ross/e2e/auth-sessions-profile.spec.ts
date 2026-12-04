import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {createE2EServer, E2EServer} from './helpers/server';

function buildConfig(dbFile: string): AppConfigInput {
  return {
    application: {
      name: 'Rocket E2E - Sessions & Profile',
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
      secret: 'e2e-sessions-profile-better-auth-secret-32-chars!',
      delivery: 'both',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
        },
      },
    },
    rbac: {
      enabled: true,
      roleField: 'role',
      defaultRole: 'user',
      roles: {
        user: {},
        admin: {},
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

test.describe('Session Management & Profile E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('manages sessions, updates profile while blocking protected fields, and deletes account with password', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-sessions-profile-e2e.db'),
    );

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'Profile E2E',
        email: 'profile-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);
    const token1 = (await reg.json()).data.token as string;

    const login2 = await server.request.post('/api/auth/login', {
      data: {
        email: 'profile-e2e@example.com',
        password: 'password123',
      },
    });
    expect(login2.status()).toBe(200);
    const token2 = (await login2.json()).data.token as string;

    // List sessions
    const listRes = await server.request.get('/api/auth/sessions', {
      headers: {authorization: `Bearer ${token1}`},
    });
    expect(listRes.status()).toBe(200);
    expect((await listRes.json()).data.sessions.length).toBeGreaterThanOrEqual(
      2,
    );

    // Revoke other sessions
    const revokeOthers = await server.request.post(
      '/api/auth/sessions/revoke-others',
      {
        headers: {authorization: `Bearer ${token1}`},
        data: {},
      },
    );
    expect(revokeOthers.status()).toBe(200);
    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {authorization: `Bearer ${token2}`},
        })
      ).status(),
    ).toBe(401);

    // Protected field blocked on PATCH /auth/me
    const blockedPatch = await server.request.patch('/api/auth/me', {
      headers: {authorization: `Bearer ${token1}`},
      data: {role: 'admin'},
    });
    expect(blockedPatch.status()).toBe(400);

    // Valid PATCH /auth/me
    const okPatch = await server.request.patch('/api/auth/me', {
      headers: {authorization: `Bearer ${token1}`},
      data: {name: 'Renamed E2E'},
    });
    expect(okPatch.status()).toBe(200);

    const meAfterPatch = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token1}`},
    });
    expect(meAfterPatch.status()).toBe(200);
    expect((await meAfterPatch.json()).data.user.name).toBe('Renamed E2E');

    // Wrong password rejected on DELETE /auth/me
    const badDelete = await server.request.delete('/api/auth/me', {
      headers: {authorization: `Bearer ${token1}`},
      data: {password: 'wrong-password'},
    });
    expect(badDelete.status()).toBe(400);

    // Valid password deletes account
    const okDelete = await server.request.delete('/api/auth/me', {
      headers: {authorization: `Bearer ${token1}`},
      data: {password: 'password123'},
    });
    expect(okDelete.status()).toBe(200);

    const meAfterDelete = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token1}`},
    });
    expect(meAfterDelete.status()).toBe(401);
  });
});
