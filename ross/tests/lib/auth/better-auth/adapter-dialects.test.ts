import Fastify from 'fastify';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';

import {resolveModel} from '@/lib/config/resolve';

import {ResolvedAppConfig} from '@/interfaces/config';

import {mysqlQueryMock, pgQueryMock} from '@tests/helpers/db-mocks';
import {mysqlConfig, pgConfig} from '@tests/helpers/test-app';

function buildAuthModels() {
  return {
    users: resolveModel({
      timestamps: false,
      fields: {
        id: {type: 'string', primaryKey: true, nullable: false},
        name: {type: 'string', nullable: false},
        email: {type: 'string', nullable: false, unique: true},
        emailVerified: {type: 'boolean', nullable: false, default: false},
        image: {type: 'string', nullable: true},
        createdAt: {type: 'datetime', nullable: false},
        updatedAt: {type: 'datetime', nullable: false},
      },
    }),
    sessions: resolveModel({
      timestamps: false,
      fields: {
        id: {type: 'string', primaryKey: true, nullable: false},
        expiresAt: {type: 'datetime', nullable: false},
        token: {type: 'string', nullable: false, unique: true},
        createdAt: {type: 'datetime', nullable: false},
        updatedAt: {type: 'datetime', nullable: false},
        ipAddress: {type: 'string', nullable: true},
        userAgent: {type: 'string', nullable: true},
        userId: {type: 'string', nullable: false},
      },
    }),
    accounts: resolveModel({
      timestamps: false,
      fields: {
        id: {type: 'string', primaryKey: true, nullable: false},
        accountId: {type: 'string', nullable: false},
        providerId: {type: 'string', nullable: false},
        userId: {type: 'string', nullable: false},
        accessToken: {type: 'string', nullable: true},
        refreshToken: {type: 'string', nullable: true},
        idToken: {type: 'string', nullable: true},
        accessTokenExpiresAt: {type: 'datetime', nullable: true},
        refreshTokenExpiresAt: {type: 'datetime', nullable: true},
        scope: {type: 'string', nullable: true},
        password: {type: 'string', nullable: true},
        createdAt: {type: 'datetime', nullable: false},
        updatedAt: {type: 'datetime', nullable: false},
      },
    }),
    verifications: resolveModel({
      timestamps: false,
      fields: {
        id: {type: 'string', primaryKey: true, nullable: false},
        identifier: {type: 'string', nullable: false},
        value: {type: 'string', nullable: false},
        expiresAt: {type: 'datetime', nullable: false},
        createdAt: {type: 'datetime', nullable: false},
        updatedAt: {type: 'datetime', nullable: false},
      },
    }),
  };
}

function buildDialectApp(engine: 'postgres' | 'mysql') {
  const fastify = Fastify();
  fastify.appConfig = {
    application: {name: 'test-app', logLevel: 'silent'},
    docs: {
      openapi: {
        enabled: false,
        path: '/docs',
        info: {title: 'Test', description: 'Test', version: '1.0.0'},
      },
    },
    infrastructure: {
      database: engine === 'postgres' ? pgConfig : mysqlConfig,
      cache: {engine: 'memory'},
    },
    data: {models: buildAuthModels()},
    apis: {},
    customEndpoints: {},
    authentication: {
      enabled: true,
      secret: 'dialect-adapter-secret-at-least-32-characters!!',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
        },
      },
    },
    integrations: {},
    apiVariants: {},
    rbac: {},
  } as unknown as ResolvedAppConfig;
  return fastify;
}

describe('better-auth drizzle adapter dialect generation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates postgres SQL via Drizzle adapter when querying sessions', async () => {
    const app = buildDialectApp('postgres');
    await app.register(databasePlugin);
    await app.register(authPlugin);
    await app.ready();

    pgQueryMock.mockResolvedValueOnce({rows: [], rowCount: 0});

    await expect(
      app.auth!.api.signInEmail({
        body: {
          email: 'alice@example.com',
          password: 'SuperSecretPassword123!',
        },
      }),
    ).rejects.toThrow();

    expect(pgQueryMock).toHaveBeenCalled();

    await app.close();
  });

  it('generates mysql SQL via Drizzle adapter when querying user records', async () => {
    const app = buildDialectApp('mysql');
    await app.register(databasePlugin);
    await app.register(authPlugin);
    await app.ready();

    mysqlQueryMock.mockResolvedValueOnce([[], []]);

    await expect(
      app.auth!.api.signInEmail({
        body: {
          email: 'alice@example.com',
          password: 'SuperSecretPassword123!',
        },
      }),
    ).rejects.toThrow();

    expect(mysqlQueryMock).toHaveBeenCalled();

    await app.close();
  });
});
