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

  test('revokes a specific session by token and revokes all sessions including current', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-sessions-revoke-e2e.db'),
    );

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'Revoke E2E',
        email: 'revoke-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);
    const token1 = (await reg.json()).data.token as string;

    const login2 = await server.request.post('/api/auth/login', {
      data: {email: 'revoke-e2e@example.com', password: 'password123'},
    });
    const token2 = (await login2.json()).data.token as string;

    const login3 = await server.request.post('/api/auth/login', {
      data: {email: 'revoke-e2e@example.com', password: 'password123'},
    });
    const token3 = (await login3.json()).data.token as string;

    // Revoke only session 2 by token
    const revokeOne = await server.request.post('/api/auth/sessions/revoke', {
      headers: {authorization: `Bearer ${token1}`},
      data: {token: token2},
    });
    expect(revokeOne.status()).toBe(200);

    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {authorization: `Bearer ${token2}`},
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {authorization: `Bearer ${token3}`},
        })
      ).status(),
    ).toBe(200);

    // Revoke all sessions (including current token1)
    const revokeAll = await server.request.post(
      '/api/auth/sessions/revoke-all',
      {
        headers: {authorization: `Bearer ${token1}`},
        data: {},
      },
    );
    expect(revokeAll.status()).toBe(200);

    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {authorization: `Bearer ${token1}`},
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await server.request.get('/api/auth/me', {
          headers: {authorization: `Bearer ${token3}`},
        })
      ).status(),
    ).toBe(401);
  });

  test('supports custom user fields in data.models.users and blocks additional locked fields on PATCH /auth/me', async () => {
    const cfg = buildConfig('./e2e/.data/test-custom-user-fields-e2e.db');
    cfg.data!.models!.users = {
      disableModelAPIs: false,
      fields: {
        bio: {
          type: 'string',
          nullable: true,
          default: 'new-user',
          apis: ['edit'],
        },
        company: {
          type: 'string',
          nullable: true,
          default: 'Acme',
          apis: ['edit'],
        },
      },
    };
    cfg.customEndpoints = {
      userProfile: {
        description: 'Read custom user fields',
        method: 'GET',
        path: '/user-profile',
        handler: {
          type: 'sql',
          sql: "SELECT bio, company FROM users WHERE email = 'custom-fields@example.com';",
        },
      },
    };
    server = await createE2EServer(cfg);

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'Custom Fields E2E',
        email: 'custom-fields@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);
    const token = (await reg.json()).data.token as string;

    // Verify custom user fields and defaults via custom SQL endpoint
    const profileBefore = await server.request.get(
      '/api/v1/custom-endpoints/user-profile',
      {
        headers: {authorization: `Bearer ${token}`},
      },
    );
    expect(profileBefore.status()).toBe(200);
    const rowsBefore = (await profileBefore.json()).data.data as Array<
      Record<string, unknown>
    >;
    expect(rowsBefore[0].bio).toBe('new-user');
    expect(rowsBefore[0].company).toBe('Acme');

    // Update custom fields via generated users model edit routes
    const patchCompanyRes = await server.request.patch(
      '/api/v1/users/bio/new-user',
      {
        headers: {authorization: `Bearer ${token}`},
        data: {company: 'Rocket'},
      },
    );
    expect(patchCompanyRes.status()).toBe(200);

    const patchBioRes = await server.request.patch(
      '/api/v1/users/company/Rocket',
      {
        headers: {authorization: `Bearer ${token}`},
        data: {bio: 'Backend engineer'},
      },
    );
    expect(patchBioRes.status()).toBe(200);

    const profileAfter = await server.request.get(
      '/api/v1/custom-endpoints/user-profile',
      {
        headers: {authorization: `Bearer ${token}`},
      },
    );
    expect(profileAfter.status()).toBe(200);
    const rowsAfter = (await profileAfter.json()).data.data as Array<
      Record<string, unknown>
    >;
    expect(rowsAfter[0].bio).toBe('Backend engineer');
    expect(rowsAfter[0].company).toBe('Rocket');

    // Update image via PATCH /auth/me and verify on GET /auth/me
    const patchMeRes = await server.request.patch('/api/auth/me', {
      headers: {authorization: `Bearer ${token}`},
      data: {image: 'https://example.com/avatar.png'},
    });
    expect(patchMeRes.status()).toBe(200);

    const meRes = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token}`},
    });
    expect(meRes.status()).toBe(200);
    expect((await meRes.json()).data.user.image).toBe(
      'https://example.com/avatar.png',
    );

    // Locked system/auth fields must all be rejected
    for (const payload of [
      {email: 'hacked@example.com'},
      {emailVerified: true},
      {twoFactorEnabled: true},
      {id: 'custom-id'},
    ]) {
      const blocked = await server.request.patch('/api/auth/me', {
        headers: {authorization: `Bearer ${token}`},
        data: payload,
      });
      expect(blocked.status()).toBe(400);
    }
  });

  test('storeInDatabase: false stores sessions in cache instead of DB and rateLimit enforces max', async () => {
    const dbFile = `./e2e/.data/auth-cache-rl-${Date.now()}.db`;
    const base = buildConfig(dbFile);
    server = await createE2EServer({
      ...base,
      authentication: {
        ...base.authentication,
        session: {
          expiresIn: '2h',
          updateAge: '30m',
          storeInDatabase: false,
        },
        rateLimit: {
          enabled: true,
          window: '1m',
          max: 3,
        },
      },
    });

    const registerRes = await server.request.post('/api/auth/register', {
      data: {
        name: 'Cache User',
        email: 'cache-user@example.com',
        password: 'Password123!',
      },
    });
    expect(registerRes.status()).toBe(200);
    const token = registerRes.headers()['set-auth-token'];
    expect(token).toBeTruthy();

    const meRes = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token}`},
    });
    expect(meRes.status()).toBe(200);
    expect((await meRes.json()).data.user.email).toBe('cache-user@example.com');

    // Session should NOT be persisted in the SQL `sessions` table
    const dbSessions = await server.app.db.query('SELECT * FROM sessions;');
    expect(dbSessions.rows).toHaveLength(0);

    // Auth rateLimit (max=3 per operation): 3 login attempts succeed, 4th is throttled with 429.
    const loginPayload = {
      email: 'cache-user@example.com',
      password: 'Password123!',
    };
    for (let i = 0; i < 3; i += 1) {
      const loginRes = await server.request.post('/api/auth/login', {
        data: loginPayload,
      });
      expect(loginRes.status()).toBe(200);
    }

    const fourthRes = await server.request.post('/api/auth/login', {
      data: loginPayload,
    });
    expect(fourthRes.status()).toBe(429);
  });

  test('allows passwordless social user with a fresh session to delete account without password', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://github.com/login/oauth/access_token')) {
        return new Response(
          JSON.stringify({
            access_token: 'e2e-gh-token',
            token_type: 'bearer',
            scope: 'read:user user:email',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({
            id: 554433,
            login: 'e2esocialdel',
            name: 'E2E Social Delete',
            email: 'e2e-social-del@example.com',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([
            {
              email: 'e2e-social-del@example.com',
              primary: true,
              verified: true,
            },
          ]),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      return originalFetch(input, init);
    };

    try {
      const dbFile = `./e2e/.data/auth-social-delete-${Date.now()}.db`;
      const base = buildConfig(dbFile);
      server = await createE2EServer({
        ...base,
        authentication: {
          ...base.authentication,
          providers: {
            emailAndPassword: {enabled: false},
            social: {
              github: {
                clientId: 'e2e-gh-client',
                clientSecret: 'e2e-gh-secret',
                scopes: ['read:user', 'user:email'],
              },
            },
          },
        },
      });

      const initRes = await server.request.post('/api/auth/sso/github', {
        data: {
          callbackURL: `${server.baseURL}/api/health`,
          disableRedirect: true,
        },
      });
      expect(initRes.status()).toBe(200);
      const state = new URL(
        (await initRes.json()).data.url as string,
      ).searchParams.get('state')!;

      const cbRes = await server.request.get(
        `/api/auth/sso/callback/github?code=e2e-code&state=${encodeURIComponent(state)}`,
        {maxRedirects: 0},
      );
      expect(cbRes.status()).toBe(302);

      const delRes = await server.request.delete('/api/auth/me', {data: {}});
      expect(delRes.status()).toBe(200);
      expect((await delRes.json()).data.success).toBe(true);

      const meAfter = await server.request.get('/api/auth/me');
      expect(meAfter.status()).toBe(401);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
