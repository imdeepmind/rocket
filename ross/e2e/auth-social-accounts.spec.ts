import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {createE2EServer, E2EServer} from './helpers/server';

function buildConfig(dbFile: string): AppConfigInput {
  return {
    application: {
      name: 'Rocket E2E - Social & Accounts',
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
      secret: 'e2e-social-better-auth-secret-at-least-32-chars!',
      trustedOrigins: ['http://localhost:3000'],
      delivery: 'both',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
        },
        social: {
          github: {
            clientId: 'e2e-gh-client',
            clientSecret: 'e2e-gh-secret',
            scopes: ['read:user', 'user:email'],
          },
        },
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

test.describe('Social Sign-In & Linked Accounts E2E', () => {
  let server: E2EServer | undefined;
  const originalFetch = globalThis.fetch;

  test.beforeEach(() => {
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
            id: 777,
            login: 'e2ecat',
            name: 'E2E Cat',
            email: 'e2ecat@example.com',
          }),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([
            {email: 'e2ecat@example.com', primary: true, verified: true},
          ]),
          {status: 200, headers: {'content-type': 'application/json'}},
        );
      }
      return originalFetch(input, init);
    };
  });

  test.afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('completes social sign-in and OAuth callback redirect with session cookie', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-social-signin-e2e.db'),
    );

    // 1. Initiate social sign-in
    const initRes = await server.request.post('/api/auth/sso/github', {
      data: {
        callbackURL: `${server.baseURL}/api/health`,
        disableRedirect: true,
      },
    });
    expect(initRes.status()).toBe(200);
    const authUrl = new URL((await initRes.json()).data.url as string);
    const state = authUrl.searchParams.get('state')!;

    // 2. Callback issues 302 + session cookie
    const callbackRes = await server.request.get(
      `/api/auth/sso/callback/github?code=e2e-code&state=${encodeURIComponent(state)}`,
      {maxRedirects: 0},
    );
    expect(callbackRes.status()).toBe(302);
    expect(callbackRes.headers()['set-cookie']).toBeTruthy();

    // 3. Authenticated /auth/me & /auth/accounts
    const meRes = await server.request.get('/api/auth/me');
    expect(meRes.status()).toBe(200);
    expect((await meRes.json()).data.user.email).toBe('e2ecat@example.com');

    const listRes = await server.request.get('/api/auth/accounts');
    expect(listRes.status()).toBe(200);
    const accounts = (await listRes.json()).data.accounts as Array<{
      accountId: string;
      providerId: string;
    }>;
    expect(accounts.some(a => a.providerId === 'github')).toBe(true);
  });

  test('links, lists, and unlinks a social account for an authenticated user', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-social-link-e2e.db'),
    );

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'Cred User',
        email: 'e2ecat@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);

    const linkRes = await server.request.post('/api/auth/accounts/link', {
      data: {
        provider: 'github',
        callbackURL: `${server.baseURL}/api/health`,
        disableRedirect: true,
      },
    });
    expect(linkRes.status()).toBe(200);
    const linkState = new URL(
      (await linkRes.json()).data.url as string,
    ).searchParams.get('state')!;

    const linkCallback = await server.request.get(
      `/api/auth/sso/callback/github?code=e2e-link-code&state=${encodeURIComponent(linkState)}`,
      {maxRedirects: 0},
    );
    expect(linkCallback.status()).toBe(302);

    const accountsAfterLink = await server.request.get('/api/auth/accounts');
    const linked = (
      (await accountsAfterLink.json()).data.accounts as Array<{
        id: string;
        accountId: string;
        providerId: string;
      }>
    ).find(a => a.providerId === 'github');
    expect(linked).toBeDefined();

    const unlinkRes = await server.request.post('/api/auth/accounts/unlink', {
      data: {accountId: linked!.id},
    });
    expect(unlinkRes.status()).toBe(200);
    expect((await unlinkRes.json()).data.status).toBe(true);
  });
});
