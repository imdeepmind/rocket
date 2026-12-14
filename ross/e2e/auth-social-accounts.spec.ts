import {expect, request as playwrightRequest, test} from '@playwright/test';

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

  test('handles OAuth state_mismatch, social-to-JWT minting, sole-account unlink protection, social account deletion, and unauthenticated link/unlink', async () => {
    const cfg = buildConfig('./e2e/.data/test-social-edge-e2e.db');
    cfg.authentication = {
      ...cfg.authentication,
      jwt: {enabled: true},
    };
    server = await createE2EServer(cfg);

    // 1. Unauthenticated accounts/link & accounts/unlink return 401
    expect(
      (
        await server.request.post('/api/auth/accounts/link', {
          data: {
            provider: 'github',
            callbackURL: `${server.baseURL}/api/health`,
            disableRedirect: true,
          },
        })
      ).status(),
    ).toBe(401);

    expect(
      (
        await server.request.post('/api/auth/accounts/unlink', {
          data: {accountId: 'non-existent'},
        })
      ).status(),
    ).toBe(401);

    // 2. OAuth callback without matching state cookie -> state_mismatch
    const mismatchRes = await server.request.get(
      '/api/auth/sso/callback/github?code=e2e-code&state=bogus-state',
      {maxRedirects: 0},
    );
    expect(mismatchRes.status()).toBe(302);
    expect(mismatchRes.headers().location).toContain('state_mismatch');

    // 3. Complete GitHub SSO sign-in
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

    const callbackRes = await server.request.get(
      `/api/auth/sso/callback/github?code=e2e-code&state=${encodeURIComponent(state)}`,
      {maxRedirects: 0},
    );
    expect(callbackRes.status()).toBe(302);

    // 4. Mint JWT from social session and authenticate cookie-free
    const tokenRes = await server.request.get('/api/auth/token');
    expect(tokenRes.status()).toBe(200);
    const jwt = (await tokenRes.json()).data.token as string;
    const jwtClient = await playwrightRequest.newContext({
      baseURL: server.baseURL,
    });
    try {
      const meJwt = await jwtClient.get('/api/auth/me', {
        headers: {authorization: `Bearer ${jwt}`},
      });
      expect(meJwt.status()).toBe(200);
      expect((await meJwt.json()).data.user.email).toBe('e2ecat@example.com');
    } finally {
      await jwtClient.dispose();
    }

    // 5. Cannot unlink the sole authentication account
    const accountsRes = await server.request.get('/api/auth/accounts');
    const accounts = (await accountsRes.json()).data.accounts as Array<{
      id: string;
      providerId: string;
    }>;
    const githubAcc = accounts.find(a => a.providerId === 'github');
    expect(githubAcc).toBeDefined();

    const unlinkSole = await server.request.post('/api/auth/accounts/unlink', {
      data: {accountId: githubAcc!.id},
    });
    expect(unlinkSole.status()).toBeGreaterThanOrEqual(400);

    // 6. Social-only user cannot delete with a password, but can delete without password on a fresh session
    const deleteWithPw = await server.request.delete('/api/auth/me', {
      data: {password: 'not-set-password'},
    });
    expect(deleteWithPw.status()).toBe(400);
    expect((await server.request.get('/api/auth/me')).status()).toBe(200);

    const deleteNoPw = await server.request.delete('/api/auth/me', {
      data: {},
    });
    expect(deleteNoPw.status()).toBe(200);
    expect((await deleteNoPw.json()).data.success).toBe(true);
    expect((await server.request.get('/api/auth/me')).status()).toBe(401);
  });

  test('initiates SSO and builds valid authorization URLs for all 36 built-in social providers', async () => {
    const standardProviders = [
      'apple',
      'atlassian',
      'cloudflare',
      'discord',
      'dropbox',
      'facebook',
      'figma',
      'github',
      'gitlab',
      'google',
      'huggingface',
      'kakao',
      'kick',
      'line',
      'linear',
      'linkedin',
      'microsoft',
      'naver',
      'notion',
      'paybin',
      'paypal',
      'polar',
      'railway',
      'reddit',
      'roblox',
      'salesforce',
      'slack',
      'spotify',
      'twitch',
      'twitter',
      'vercel',
      'vk',
      'wechat',
      'zoom',
    ] as const;

    const socialConfig: Record<
      string,
      Record<string, unknown>
    > = Object.fromEntries(
      standardProviders.map(name => [
        name,
        {
          clientId: `e2e-${name}-client`,
          clientSecret: `e2e-${name}-secret`,
        },
      ]),
    );

    socialConfig.cognito = {
      clientId: 'e2e-cognito-client',
      clientSecret: 'e2e-cognito-secret',
      domain: 'e2e-auth.auth.us-east-1.amazoncognito.com',
      region: 'us-east-1',
      userPoolId: 'us-east-1_E2EPool',
    };
    socialConfig.tiktok = {
      clientKey: 'e2e-tiktok-key',
      clientSecret: 'e2e-tiktok-secret',
    };

    const cfg = buildConfig('./e2e/.data/test-social-all-36-e2e.db');
    cfg.authentication = {
      ...cfg.authentication,
      providers: {
        ...cfg.authentication?.providers,
        social: socialConfig as NonNullable<
          NonNullable<typeof cfg.authentication>['providers']
        >['social'],
      },
    };
    server = await createE2EServer(cfg);

    const allProviders = [...standardProviders, 'cognito', 'tiktok'];
    expect(allProviders).toHaveLength(36);

    for (const provider of allProviders) {
      const res = await server.request.post(`/api/auth/sso/${provider}`, {
        data: {
          callbackURL: `${server.baseURL}/api/health`,
          disableRedirect: true,
        },
      });
      expect(res.status(), `provider ${provider} should return 200`).toBe(200);
      const body = (await res.json()) as {
        data: {url: string; redirect: boolean};
      };
      const authUrl = new URL(body.data.url);
      expect(authUrl.searchParams.get('state')).toBeTruthy();

      if (provider === 'cognito') {
        expect(authUrl.hostname).toBe(
          'e2e-auth.auth.us-east-1.amazoncognito.com',
        );
      }
      if (provider === 'tiktok') {
        expect(authUrl.searchParams.get('client_key')).toBe('e2e-tiktok-key');
      }
    }
  });
});
