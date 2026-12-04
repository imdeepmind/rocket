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

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    return '';
  }
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  return list.map(entry => entry.split(';')[0]).join('; ');
}

function stubGithubOAuthFetch(profile: {
  id: number;
  login: string;
  name: string;
  email: string;
}) {
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.startsWith('https://github.com/login/oauth/access_token')) {
        return new Response(
          JSON.stringify({
            access_token: 'mock-gh-access-token',
            token_type: 'bearer',
            scope: 'read:user user:email',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }

      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({
            id: profile.id,
            login: profile.login,
            name: profile.name,
            email: profile.email,
            avatar_url: 'https://avatars.example.com/u/1',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }

      if (url === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([
            {email: profile.email, primary: true, verified: true},
          ]),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }

      return realFetch(input, init);
    }),
  );
}

describe('Social Sign-In & Linked Account Routes', () => {
  const tempDirs: string[] = [];
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    vi.unstubAllGlobals();
    while (apps.length > 0) {
      await apps.pop()!.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, {recursive: true, force: true});
    }
  });

  async function buildTestServer(options?: {
    withSocial?: boolean;
    withSwagger?: boolean;
  }) {
    const dir = mkdtempSync(join(tmpdir(), 'ross-social-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');
    const withSocial = options?.withSocial ?? true;

    const config = buildEnabledAuth(
      {
        delivery: 'both',
        trustedOrigins: ['http://localhost:3000'],
        session: {
          cookie: {
            prefix: 'ross',
            secure: false,
            httpOnly: true,
            sameSite: 'lax',
          },
        },
        providers: {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
          },
          ...(withSocial
            ? {
                social: {
                  github: {
                    clientId: 'gh-client-id',
                    clientSecret: 'gh-client-secret',
                    scopes: ['read:user', 'user:email'],
                  },
                },
              }
            : {}),
        },
      },
      {
        application: {
          name: 'Social Test',
          baseURL: 'http://localhost:3000',
        },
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

  it('skips SSO routes when no social providers are configured and requires auth on /auth/accounts*', async () => {
    const noSocial = await buildTestServer({withSocial: false});
    const ssoRes = await noSocial.app.inject({
      method: 'POST',
      url: '/api/auth/sso/github',
    });
    expect(ssoRes.statusCode).toBe(404);

    for (const [method, url, payload] of [
      ['GET', '/api/auth/accounts', undefined],
      ['POST', '/api/auth/accounts/link', {provider: 'github'}],
      ['POST', '/api/auth/accounts/unlink', {accountId: 'acc-1'}],
    ] as const) {
      const res = await noSocial.app.inject({
        method,
        url,
        ...(payload ? {payload} : {}),
      });
      expect(res.statusCode).toBe(401);
    }
  });

  it('completes social sign-in, state/PKCE cookie round-trip, OAuth callback 302, and cookie flags', async () => {
    stubGithubOAuthFetch({
      id: 4242,
      login: 'octocat',
      name: 'Octo Cat',
      email: 'octo@example.com',
    });

    const {app} = await buildTestServer({withSocial: true});

    // Initiate with empty body
    const defaultInit = await app.inject({
      method: 'POST',
      url: '/api/auth/sso/github',
    });
    expect(defaultInit.statusCode).toBe(200);
    expect(defaultInit.json().data.url).toContain(
      'https://github.com/login/oauth/authorize',
    );

    // Initiate with callbackURL and capture state cookie
    const initRes = await app.inject({
      method: 'POST',
      url: '/api/auth/sso/github',
      payload: {
        callbackURL: 'http://localhost:3000/dashboard',
        disableRedirect: true,
      },
    });
    expect(initRes.statusCode).toBe(200);
    const authUrl = new URL(initRes.json().data.url as string);
    const state = authUrl.searchParams.get('state');
    expect(state).toBeTruthy();
    expect(authUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/auth/sso/callback/github',
    );

    const stateSetCookie = initRes.headers['set-cookie'];
    expect(stateSetCookie).toBeDefined();
    const stateCookieStr = Array.isArray(stateSetCookie)
      ? stateSetCookie.join('; ')
      : String(stateSetCookie);
    expect(stateCookieStr).toContain('ross.');
    expect(stateCookieStr).toContain('HttpOnly');
    expect(stateCookieStr).toContain('SameSite=Lax');

    const stateCookieHeader = extractCookieHeader(stateSetCookie);

    // Callback with state cookie issues 302 + session set-cookie
    const callbackRes = await app.inject({
      method: 'GET',
      url: `/api/auth/sso/callback/github?code=mock-code&state=${encodeURIComponent(state!)}`,
      headers: {cookie: stateCookieHeader},
    });
    expect(callbackRes.statusCode).toBe(302);
    expect(callbackRes.headers.location).toBe(
      'http://localhost:3000/dashboard',
    );
    const sessionCookieHeader = extractCookieHeader(
      callbackRes.headers['set-cookie'],
    );
    expect(sessionCookieHeader).toContain('ross.session_token=');

    // Session cookie authenticates /auth/me
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {cookie: sessionCookieHeader},
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.user.email).toBe('octo@example.com');

    // Error handling paths: unknown provider & callback error
    const unknownProvider = await app.inject({
      method: 'POST',
      url: '/api/auth/sso/unknown',
      payload: {},
    });
    expect(unknownProvider.statusCode).toBe(404);

    const errorCallback = await app.inject({
      method: 'GET',
      url: '/api/auth/sso/callback/github?error=access_denied',
    });
    expect(errorCallback.statusCode).toBe(302);

    vi.spyOn(app.auth!.api, 'callbackOAuth').mockResolvedValueOnce(
      new Response(JSON.stringify({message: 'Callback rejected'}), {
        status: 400,
        headers: {'content-type': 'application/json'},
      }) as never,
    );
    const failedCallback = await app.inject({
      method: 'GET',
      url: '/api/auth/sso/callback/github?code=bad&state=bad',
    });
    expect(failedCallback.statusCode).toBe(400);

    vi.spyOn(app.auth!.api, 'callbackOAuth').mockResolvedValueOnce(
      new Response('Bad Gateway', {status: 502}) as never,
    );
    const nonJsonCallback = await app.inject({
      method: 'GET',
      url: '/api/auth/sso/callback/github?code=bad&state=bad',
    });
    expect(nonJsonCallback.statusCode).toBe(502);

    vi.spyOn(app.auth!.api, 'callbackOAuth').mockRejectedValueOnce(
      new Error('Unexpected callback error'),
    );
    const thrownCallback = await app.inject({
      method: 'GET',
      url: '/api/auth/sso/callback/github?code=bad&state=bad',
    });
    expect(thrownCallback.statusCode).toBe(500);
  });

  it('lists, links, and unlinks social accounts for an authenticated user', async () => {
    stubGithubOAuthFetch({
      id: 9001,
      login: 'linkedcat',
      name: 'Linked Cat',
      email: 'linked@example.com',
    });

    const {app} = await buildTestServer({withSocial: true});

    // Register email/password user first
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Linked Cat',
        email: 'linked@example.com',
        password: 'password123',
      },
    });
    const sessionCookie = extractCookieHeader(reg.headers['set-cookie']);

    // Link github account
    const linkRes = await app.inject({
      method: 'POST',
      url: '/api/auth/accounts/link',
      headers: {cookie: sessionCookie},
      payload: {
        provider: 'github',
        callbackURL: 'http://localhost:3000/settings',
        disableRedirect: true,
      },
    });
    expect(linkRes.statusCode).toBe(200);
    const linkUrl = new URL(linkRes.json().data.url as string);
    const linkState = linkUrl.searchParams.get('state')!;
    const linkCookie = extractCookieHeader(linkRes.headers['set-cookie']);

    const callbackRes = await app.inject({
      method: 'GET',
      url: `/api/auth/sso/callback/github?code=link-code&state=${encodeURIComponent(linkState)}`,
      headers: {cookie: `${sessionCookie}; ${linkCookie}`},
    });
    expect(callbackRes.statusCode).toBe(302);

    // List accounts shows credential + github
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/auth/accounts',
      headers: {cookie: sessionCookie},
    });
    expect(listRes.statusCode).toBe(200);
    const accounts = listRes.json().data.accounts as Array<{
      id: string;
      accountId: string;
      providerId: string;
    }>;
    const githubAccount = accounts.find(a => a.providerId === 'github');
    expect(githubAccount).toBeDefined();

    // Unlink github account
    const unlinkRes = await app.inject({
      method: 'POST',
      url: '/api/auth/accounts/unlink',
      headers: {cookie: sessionCookie},
      payload: {accountId: githubAccount!.id},
    });
    expect(unlinkRes.statusCode).toBe(200);
    expect(unlinkRes.json().data.status).toBe(true);

    // Unlinking nonexistent account returns error
    const unlinkMissing = await app.inject({
      method: 'POST',
      url: '/api/auth/accounts/unlink',
      headers: {cookie: sessionCookie},
      payload: {accountId: 'nonexistent'},
    });
    expect(unlinkMissing.statusCode).toBe(400);
  });

  it('publishes OpenAPI schemas for all SSO and account routes', async () => {
    const {app} = await buildTestServer({withSocial: true, withSwagger: true});
    const spec = app.swagger();

    expect(spec.paths?.['/api/auth/sso/{provider}']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/sso/callback/{id}']?.get).toBeDefined();
    expect(spec.paths?.['/api/auth/accounts']?.get).toBeDefined();
    expect(spec.paths?.['/api/auth/accounts/link']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/accounts/unlink']?.post).toBeDefined();
  });
});
