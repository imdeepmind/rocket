import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {createE2EServer, E2EServer} from './helpers/server';

function buildMinimalAuthConfig(
  enabled: boolean,
  dbFile: string,
): AppConfigInput {
  return {
    application: {
      name: 'Rocket E2E - Auth Feature Gating',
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
    authentication: enabled
      ? {
          enabled: true,
          secret: 'e2e-gating-better-auth-secret-at-least-32-chars!',
          delivery: 'both',
          providers: {
            emailAndPassword: {
              enabled: true,
              requireEmailVerification: false,
            },
          },
          mfa: {enabled: false},
          apiKey: {enabled: false},
          jwt: {enabled: false},
        }
      : {
          enabled: false,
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

test.describe('Auth Feature-Gating E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('returns 404 for disabled auth sub-feature routes (mfa, apiKey, jwt, social)', async () => {
    server = await createE2EServer(
      buildMinimalAuthConfig(true, './e2e/.data/test-auth-gating-sub.db'),
    );

    expect(
      (
        await server.request.post('/api/auth/mfa/enable', {
          data: {password: 'password123'},
        })
      ).status(),
    ).toBe(404);

    expect((await server.request.get('/api/auth/api-keys')).status()).toBe(404);
    expect((await server.request.get('/api/auth/token')).status()).toBe(404);
    expect((await server.request.get('/api/auth/jwks')).status()).toBe(404);

    expect(
      (
        await server.request.post('/api/auth/sso/github', {
          data: {callbackURL: 'http://localhost:3000/api/health'},
        })
      ).status(),
    ).toBe(404);
  });

  test('returns 404 for all /api/auth/* routes when authentication.enabled is false', async () => {
    server = await createE2EServer(
      buildMinimalAuthConfig(false, './e2e/.data/test-auth-gating-off.db'),
    );

    expect((await server.request.get('/api/auth/me')).status()).toBe(404);
    expect(
      (
        await server.request.post('/api/auth/login', {
          data: {email: 'user@example.com', password: 'password123'},
        })
      ).status(),
    ).toBe(404);
  });
});
