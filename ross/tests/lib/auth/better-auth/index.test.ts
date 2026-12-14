import Fastify from 'fastify';
import {afterEach, describe, expect, it} from 'vitest';

import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';

import {createAuth, mapEngineToDrizzleProvider} from '@/lib/auth/better-auth';

import {ResolvedAppConfig} from '@/interfaces/config';

import {pgConfig, sqliteConfig} from '@tests/helpers/test-app';

function buildAppConfig(
  overrides?: Partial<ResolvedAppConfig>,
): ResolvedAppConfig {
  return {
    application: {
      name: 'test',
      baseURL: 'https://auth.example.com',
      logLevel: 'error',
    },
    docs: {
      openapi: {
        enabled: false,
        path: '/docs',
        info: {title: 'Test', description: 'Test', version: '1.0.0'},
      },
    },
    infrastructure: {
      database: sqliteConfig,
      cache: {engine: 'memory'},
    },
    data: {models: {}},
    apis: {},
    customEndpoints: {},
    authentication: {
      enabled: true,
      secret: 'test-better-auth-secret-minimum-32-chars!!',
      trustedOrigins: [],
      delivery: 'cookie',
      session: {
        expiresIn: '7d',
        updateAge: '1d',
        storeInDatabase: true,
        cookie: {
          secure: false,
          httpOnly: true,
          sameSite: 'lax',
        },
      },
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
          minPasswordLength: 8,
          maxPasswordLength: 128,
          otpExpiresIn: '5m',
        },
        social: {},
      },
      apiKey: {enabled: false},
      mfa: {enabled: false, otpPeriod: '5m'},
      rateLimit: {enabled: false, window: 60, max: 100},
    },
    integrations: {},
    apiVariants: {},
    rbac: {},
    ...overrides,
  } as ResolvedAppConfig;
}

describe('better-auth core bootstrap', () => {
  const originalBaseUrl = process.env.BETTER_AUTH_URL;

  afterEach(() => {
    if (originalBaseUrl === undefined) {
      delete process.env.BETTER_AUTH_URL;
    } else {
      process.env.BETTER_AUTH_URL = originalBaseUrl;
    }
  });

  it('maps ross database engines to Drizzle adapter providers', () => {
    expect(mapEngineToDrizzleProvider('postgres')).toBe('pg');
    expect(mapEngineToDrizzleProvider('mysql')).toBe('mysql');
    expect(mapEngineToDrizzleProvider('sqlite')).toBe('sqlite');
  });

  it('uses configured secret and baseURL when provided', async () => {
    const app = Fastify();
    app.appConfig = buildAppConfig();
    await app.register(databasePlugin);

    const auth = createAuth(app);
    expect(auth.options.secret).toBe(
      'test-better-auth-secret-minimum-32-chars!!',
    );
    expect(auth.options.baseURL).toBe('https://auth.example.com');

    await app.close();
  });

  it('throws when authentication is disabled or secret is missing', async () => {
    const app = Fastify();
    app.appConfig = buildAppConfig({
      authentication: {enabled: false},
    });
    await app.register(databasePlugin);

    expect(() => createAuth(app)).toThrow(
      /createAuth requires authentication\.enabled=true/,
    );
    await app.close();

    const missingSecretApp = Fastify();
    missingSecretApp.appConfig = buildAppConfig({
      authentication: {enabled: true} as ResolvedAppConfig['authentication'],
    });
    await missingSecretApp.register(databasePlugin);

    expect(() => createAuth(missingSecretApp)).toThrow(
      /createAuth requires authentication\.enabled=true/,
    );
    await missingSecretApp.close();
  });

  it('falls back to localhost baseURL when application.baseURL and BETTER_AUTH_URL are unset', async () => {
    delete process.env.BETTER_AUTH_URL;
    const app = Fastify();
    app.appConfig = buildAppConfig({
      application: {
        name: 'test',
        logLevel: 'error',
      } as ResolvedAppConfig['application'],
      infrastructure: {
        database: pgConfig,
        cache: {engine: 'memory'},
      } as unknown as ResolvedAppConfig['infrastructure'],
    });
    await app.register(databasePlugin);

    const auth = createAuth(app);
    expect(auth.options.baseURL).toBe('http://localhost:3000');

    await app.close();
  });

  it('decorates fastify.auth only when authentication.enabled is true', async () => {
    const enabledApp = Fastify();
    enabledApp.appConfig = buildAppConfig();
    await enabledApp.register(databasePlugin);
    await enabledApp.register(authPlugin);
    await enabledApp.ready();

    expect(enabledApp.auth).toBeDefined();
    expect(typeof enabledApp.auth?.api.getSession).toBe('function');
    await enabledApp.close();

    const disabledApp = Fastify();
    disabledApp.appConfig = buildAppConfig({
      authentication: {enabled: false},
    });
    await disabledApp.register(databasePlugin);
    await disabledApp.register(authPlugin);
    await disabledApp.ready();

    expect(disabledApp.auth).toBeUndefined();
    await disabledApp.close();
  });

  it('applies cookie attribute and emailAndPassword defaults when sparse objects are provided', async () => {
    const app = Fastify();
    app.appConfig = buildAppConfig({
      authentication: {
        enabled: true,
        secret: 'test-better-auth-secret-minimum-32-chars!!',
        trustedOrigins: [],
        session: {
          cookie: {
            prefix: 'custom',
            domain: 'example.com',
          },
        },
        apiKey: {
          enabled: true,
        },
        mfa: {
          enabled: true,
        },
        providers: {
          emailAndPassword: {},
        },
      } as ResolvedAppConfig['authentication'],
    });
    await app.register(databasePlugin);

    const auth = createAuth(app);
    expect(auth.options.advanced?.cookiePrefix).toBe('custom');
    expect(auth.options.advanced?.defaultCookieAttributes?.domain).toBe(
      'example.com',
    );
    expect(auth.options.emailAndPassword?.enabled).toBe(false);

    await app.close();
  });

  it('forwards provider-specific social options to Better Auth', async () => {
    const app = Fastify();
    app.appConfig = buildAppConfig({
      authentication: {
        enabled: true,
        secret: 'test-better-auth-secret-minimum-32-chars!!',
        trustedOrigins: [],
        providers: {
          social: {
            cognito: {
              clientId: 'cid',
              clientSecret: 'csec',
              domain: 'app.auth.us-east-1.amazoncognito.com',
              region: 'us-east-1',
              userPoolId: 'us-east-1_pool',
              scopes: ['openid', 'email'],
            },
            tiktok: {
              clientKey: 'tkey',
              clientSecret: 'tsec',
              scopes: ['user.info.basic'],
            },
            microsoft: {
              clientId: 'mid',
              clientSecret: 'msec',
              tenantId: 'organizations',
            },
          },
        },
      } as ResolvedAppConfig['authentication'],
    });
    await app.register(databasePlugin);

    const auth = createAuth(app);
    const providers = auth.options.socialProviders as Record<
      string,
      Record<string, unknown>
    >;
    expect(providers.cognito).toMatchObject({
      clientId: 'cid',
      clientSecret: 'csec',
      domain: 'app.auth.us-east-1.amazoncognito.com',
      region: 'us-east-1',
      userPoolId: 'us-east-1_pool',
      scope: ['openid', 'email'],
      redirectURI: 'https://auth.example.com/api/auth/sso/callback/cognito',
    });
    expect(providers.tiktok).toMatchObject({
      clientKey: 'tkey',
      clientSecret: 'tsec',
      scope: ['user.info.basic'],
      redirectURI: 'https://auth.example.com/api/auth/sso/callback/tiktok',
    });
    expect(providers.microsoft).toMatchObject({
      clientId: 'mid',
      clientSecret: 'msec',
      tenantId: 'organizations',
      redirectURI: 'https://auth.example.com/api/auth/sso/callback/microsoft',
    });

    await app.close();
  });
});
