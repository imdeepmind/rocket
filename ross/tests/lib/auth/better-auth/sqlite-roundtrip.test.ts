import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import Fastify from 'fastify';
import {describe, expect, it, vi} from 'vitest';

import {ModelConfig, ResolvedAppConfig} from '@/interfaces/config';

vi.unmock('better-sqlite3');

export function buildBetterAuthCoreModels(): Record<string, ModelConfig> {
  return {
    users: {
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
    },
    sessions: {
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
      relations: {
        fk_session_user: {
          type: 'belongsTo',
          model: 'users',
          localField: 'userId',
          foreignField: 'id',
          onDelete: 'cascade',
        },
      },
      indexes: {
        idx_session_userId: {fields: ['userId'], unique: false},
      },
    },
    accounts: {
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
      relations: {
        fk_account_user: {
          type: 'belongsTo',
          model: 'users',
          localField: 'userId',
          foreignField: 'id',
          onDelete: 'cascade',
        },
      },
      indexes: {
        idx_account_userId: {fields: ['userId'], unique: false},
      },
    },
    verifications: {
      timestamps: false,
      fields: {
        id: {type: 'string', primaryKey: true, nullable: false},
        identifier: {type: 'string', nullable: false},
        value: {type: 'string', nullable: false},
        expiresAt: {type: 'datetime', nullable: false},
        createdAt: {type: 'datetime', nullable: false},
        updatedAt: {type: 'datetime', nullable: false},
      },
      indexes: {
        idx_verification_identifier: {fields: ['identifier'], unique: false},
      },
    },
  };
}

function extractCookieHeader(headers: Headers): string {
  const cookies = headers.getSetCookie();
  return cookies.map(entry => entry.split(';')[0]).join('; ');
}

describe('better-auth sqlite round-trip', () => {
  it('completes signUpEmail -> getSession -> signOut via app.auth backed by app.db.builder', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ross-ba-sqlite-'));
    const dbPath = path.join(tmpDir, 'auth.db');

    const {default: migrateDatabase} = await import('@/migrator/index');
    const {resolveModel} = await import('@/lib/config/resolve');
    const {default: databasePlugin} = await import('@/plugin/database');
    const {default: authPlugin} = await import('@/plugin/auth');

    const rawModels = buildBetterAuthCoreModels();
    const resolvedModels = Object.fromEntries(
      Object.entries(rawModels).map(([name, m]) => [name, resolveModel(m)]),
    );

    const appConfig = {
      application: {name: 'test-app', logLevel: 'silent'},
      docs: {
        openapi: {
          enabled: false,
          path: '/docs',
          info: {title: 'Test', description: 'Test', version: '1.0.0'},
        },
      },
      infrastructure: {
        database: {
          engine: 'sqlite',
          connection: {url: dbPath},
        },
        cache: {engine: 'memory'},
      },
      data: {models: resolvedModels},
      apis: {},
      customEndpoints: {},
      authentication: {
        enabled: true,
        secret: 'round-trip-secret-must-be-at-least-32-chars!',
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

    const app = Fastify();
    try {
      await migrateDatabase(appConfig);

      app.appConfig = appConfig;
      await app.register(databasePlugin);
      await app.register(authPlugin);
      await app.ready();

      expect(app.auth).toBeDefined();

      const signUpResult = await app.auth!.api.signUpEmail({
        body: {
          name: 'Alice Example',
          email: 'alice@example.com',
          password: 'SuperSecretPassword123!',
        },
        returnHeaders: true,
      });

      expect(signUpResult.response.user.email).toBe('alice@example.com');
      const cookieHeader = extractCookieHeader(signUpResult.headers);
      expect(cookieHeader).toContain('better-auth.session_token=');

      const sessionAfterSignUp = await app.auth!.api.getSession({
        headers: new Headers({cookie: cookieHeader}),
      });
      expect(sessionAfterSignUp).not.toBeNull();
      expect(sessionAfterSignUp?.user.email).toBe('alice@example.com');

      await app.auth!.api.signOut({
        headers: new Headers({cookie: cookieHeader}),
      });

      const sessionAfterSignOut = await app.auth!.api.getSession({
        headers: new Headers({cookie: cookieHeader}),
      });
      expect(sessionAfterSignOut).toBeNull();
    } finally {
      await app.close();
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });
});
