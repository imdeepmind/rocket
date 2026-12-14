import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {eq} from 'drizzle-orm';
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

function extractCookie(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    throw new Error('Expected set-cookie header');
  }
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  return list.map(entry => entry.split(';')[0]).join('; ');
}

describe('Session Management & Profile Auth Routes', () => {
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
    withSwagger?: boolean;
    providers?: Record<string, unknown>;
  }) {
    const dir = mkdtempSync(join(tmpdir(), 'ross-sess-profile-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');

    const config = buildEnabledAuth(
      {
        delivery: 'both',
        providers: options?.providers ?? {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
          },
        },
      },
      {
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbPath},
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

  it('requires authentication on all session management and profile routes', async () => {
    const {app} = await buildTestServer();

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
    });
    expect(listRes.statusCode).toBe(401);

    const revokeRes = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke',
      payload: {token: 'abc'},
    });
    expect(revokeRes.statusCode).toBe(401);

    const revokeAllRes = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke-all',
    });
    expect(revokeAllRes.statusCode).toBe(401);

    const revokeOthersRes = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke-others',
    });
    expect(revokeOthersRes.statusCode).toBe(401);

    const patchMe = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      payload: {name: 'Nope'},
    });
    expect(patchMe.statusCode).toBe(401);

    const deleteMe = await app.inject({
      method: 'DELETE',
      url: '/api/auth/me',
      payload: {password: 'password123'},
    });
    expect(deleteMe.statusCode).toBe(401);
  });

  it('lists and revokes sessions, invalidating cookie when current session is revoked', async () => {
    const {app} = await buildTestServer();

    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Session User',
        email: 'sess@example.com',
        password: 'password123',
      },
    });

    const login1 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'sess@example.com', password: 'password123'},
    });
    const cookie1 = extractCookie(login1.headers['set-cookie']);

    const login2 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'sess@example.com', password: 'password123'},
    });
    const cookie2 = extractCookie(login2.headers['set-cookie']);

    const login3 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'sess@example.com', password: 'password123'},
    });
    const token3 = login3.json().data.token as string;

    // List sessions
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
      headers: {cookie: cookie1},
    });
    expect(listRes.statusCode).toBe(200);
    const sessions = listRes.json().data.sessions as Array<{token: string}>;
    expect(sessions.length).toBeGreaterThanOrEqual(3);

    // Revoke session 3 by token
    const revokeRes = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke',
      headers: {cookie: cookie1},
      payload: {token: token3},
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json().data.status).toBe(true);

    const me3 = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token3}`},
    });
    expect(me3.statusCode).toBe(401);

    // Revoke current session (session 2) and verify cookie is cleared / invalidated
    const token2 = login2.json().data.token as string;
    const revokeCurrent = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke',
      headers: {cookie: cookie2},
      payload: {token: token2},
    });
    expect(revokeCurrent.statusCode).toBe(200);
    expect(revokeCurrent.headers['set-cookie']).toBeDefined();

    const me2AfterRevoke = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {cookie: cookie2},
    });
    expect(me2AfterRevoke.statusCode).toBe(401);

    // Create another session, then revoke-others from session 1
    const login4 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'sess@example.com', password: 'password123'},
    });
    const cookie4 = extractCookie(login4.headers['set-cookie']);

    const revokeOthers = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke-others',
      headers: {cookie: cookie1},
    });
    expect(revokeOthers.statusCode).toBe(200);
    expect(revokeOthers.json().data.status).toBe(true);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: {cookie: cookie1},
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: {cookie: cookie4},
        })
      ).statusCode,
    ).toBe(401);

    // Revoke all sessions
    const revokeAll = await app.inject({
      method: 'POST',
      url: '/api/auth/sessions/revoke-all',
      headers: {cookie: cookie1},
    });
    expect(revokeAll.statusCode).toBe(200);
    expect(revokeAll.json().data.status).toBe(true);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: {cookie: cookie1},
        })
      ).statusCode,
    ).toBe(401);
  });

  it('updates profile via PATCH /auth/me and blocks protected fields', async () => {
    const {app} = await buildTestServer();

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Original Name',
        email: 'profile@example.com',
        password: 'password123',
      },
    });
    const token = reg.json().data.token as string;

    // Reject protected fields
    for (const payload of [
      {emailVerified: true},
      {twoFactorEnabled: true},
      {role: 'admin'},
    ]) {
      const blocked = await app.inject({
        method: 'PATCH',
        url: '/api/auth/me',
        headers: {authorization: `Bearer ${token}`},
        payload,
      });
      expect(blocked.statusCode).toBe(400);
    }

    // Valid update
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token}`},
      payload: {
        name: 'Updated Name',
        image: 'https://example.com/avatar.png',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.status).toBe(true);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token}`},
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.user.name).toBe('Updated Name');
    expect(meRes.json().data.user.role).toBe('user');
  });

  it('requires password re-auth for DELETE /auth/me and cascades session and account rows', async () => {
    const {app} = await buildTestServer();

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Delete User',
        email: 'delete@example.com',
        password: 'password123',
      },
    });
    const userId = reg.json().data.user.id as string;
    const token = reg.json().data.token as string;

    // Wrong password rejected
    const wrongPw = await app.inject({
      method: 'DELETE',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token}`},
      payload: {password: 'wrong-password'},
    });
    expect(wrongPw.statusCode).toBe(400);

    // Valid password deletes user and cascades sessions & accounts
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token}`},
      payload: {password: 'password123'},
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().data.success).toBe(true);

    const meAfter = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token}`},
    });
    expect(meAfter.statusCode).toBe(401);

    const db = app.db.builder as {
      select: () => {
        from: (t: unknown) => {
          where: (c: unknown) => Promise<unknown[]>;
        };
      };
    };
    const {users, sessions, accounts} = app.db.tables as Record<string, never>;
    const remainingUsers = await db
      .select()
      .from(users)
      .where(eq(users['id'], userId));
    const remainingSessions = await db
      .select()
      .from(sessions)
      .where(eq(sessions['userId'], userId));
    const remainingAccounts = await db
      .select()
      .from(accounts)
      .where(eq(accounts['userId'], userId));

    expect(remainingUsers).toHaveLength(0);
    expect(remainingSessions).toHaveLength(0);
    expect(remainingAccounts).toHaveLength(0);
  });

  it('allows passwordless social user with a fresh session to delete account via DELETE /auth/me and rejects stale sessions', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://github.com/login/oauth/access_token')) {
        return new Response(
          JSON.stringify({
            access_token: 'gh-token',
            token_type: 'bearer',
            scope: 'read:user user:email',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({
            id: 98765,
            login: 'socialdel',
            name: 'Social Delete',
            email: 'social-delete@example.com',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([
            {
              email: 'social-delete@example.com',
              primary: true,
              verified: true,
            },
          ]),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      return originalFetch(input);
    }) as typeof fetch;

    try {
      const {app} = await buildTestServer({
        providers: {
          emailAndPassword: {enabled: false},
          social: {
            github: {
              clientId: 'gh-client',
              clientSecret: 'gh-secret',
              scopes: ['read:user', 'user:email'],
            },
          },
        },
      });

      const signInSocialUser = async () => {
        const initRes = await app.inject({
          method: 'POST',
          url: '/api/auth/sso/github',
          payload: {
            callbackURL: 'http://localhost:3000/api/health',
            disableRedirect: true,
          },
        });
        expect(initRes.statusCode).toBe(200);
        const stateCookie = extractCookie(initRes.headers['set-cookie']);
        const state = new URL(
          initRes.json().data.url as string,
        ).searchParams.get('state')!;

        const cbRes = await app.inject({
          method: 'GET',
          url: `/api/auth/sso/callback/github?code=test-code&state=${encodeURIComponent(state)}`,
          headers: {cookie: stateCookie},
        });
        expect(cbRes.statusCode).toBe(302);
        return extractCookie(cbRes.headers['set-cookie']);
      };

      // 1. Fresh session with omitted body succeeds
      const cookie1 = await signInSocialUser();
      const delNoBody = await app.inject({
        method: 'DELETE',
        url: '/api/auth/me',
        headers: {cookie: cookie1},
      });
      expect(delNoBody.statusCode).toBe(200);
      expect(delNoBody.json().data.success).toBe(true);

      const meAfter = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: {cookie: cookie1},
      });
      expect(meAfter.statusCode).toBe(401);

      // 2. Fresh session with empty {} body succeeds
      const cookie2 = await signInSocialUser();
      const delEmptyBody = await app.inject({
        method: 'DELETE',
        url: '/api/auth/me',
        headers: {cookie: cookie2},
        payload: {},
      });
      expect(delEmptyBody.statusCode).toBe(200);
      expect(delEmptyBody.json().data.success).toBe(true);

      // 3. Stale session without password is rejected
      const cookie3 = await signInSocialUser();
      await app.db.query('UPDATE sessions SET "createdAt" = 0;');
      const delStale = await app.inject({
        method: 'DELETE',
        url: '/api/auth/me',
        headers: {cookie: cookie3},
        payload: {},
      });
      expect(delStale.statusCode).toBe(400);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('publishes OpenAPI schemas for all session management and profile routes', async () => {
    const {app} = await buildTestServer({withSwagger: true});
    const spec = app.swagger();

    expect(spec.paths?.['/api/auth/sessions']?.get).toBeDefined();
    expect(spec.paths?.['/api/auth/sessions/revoke']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/sessions/revoke-all']?.post).toBeDefined();
    expect(
      spec.paths?.['/api/auth/sessions/revoke-others']?.post,
    ).toBeDefined();
    expect(spec.paths?.['/api/auth/me']?.patch).toBeDefined();
    expect(spec.paths?.['/api/auth/me']?.delete).toBeDefined();
  });
});
