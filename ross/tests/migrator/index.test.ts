import {pushSchema as pushMysqlSchema} from 'drizzle-kit/payload/mysql';
import {pushSchema as pushPostgresSchema} from 'drizzle-kit/payload/postgres';
import {pushSchema as pushSqliteSchema} from 'drizzle-kit/payload/sqlite';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {
  discoverMigrations,
  validateMigrations,
} from '@/migrator/custom/discovery';
import {runCustomMigrations} from '@/migrator/custom/runner';
import migrateDatabase from '@/migrator/index';

import {resolveModel} from '@/lib/config/resolve';

import {ModelConfig, ResolvedAppConfig} from '@/interfaces/config';
import {DiscoveredMigration} from '@/interfaces/migrations';

import {
  mysqlEndMock,
  mysqlQueryMock,
  pgEndMock,
  sqliteAllMock,
  sqliteCloseMock,
  sqliteExecMock,
} from '@tests/helpers/db-mocks';

vi.mock('@/migrator/hints', async importOriginal => {
  const actual = await importOriginal<typeof import('@/migrator/hints')>();
  return {
    ...actual,
    promptForMissingHints: vi.fn().mockResolvedValue([
      {
        type: 'create',
        kind: 'table',
        entity: ['public', 'notes'],
      },
    ]),
  };
});

type MigratorTestConfig = Omit<ResolvedAppConfig, 'data'> & {
  data: {models: Record<string, ModelConfig>};
};

const runMigrate = async (config: MigratorTestConfig) => {
  const resolved = {
    ...config,
    data: {
      models: Object.fromEntries(
        Object.entries(config.data.models).map(([name, model]) => [
          name,
          resolveModel(model),
        ]),
      ),
    },
  } as ResolvedAppConfig;

  await migrateDatabase(resolved);

  return resolved;
};

vi.mock('drizzle-kit/payload/postgres', () => ({
  pushSchema: vi.fn(),
}));

vi.mock('drizzle-kit/payload/mysql', () => ({
  pushSchema: vi.fn(),
}));

vi.mock('drizzle-kit/payload/sqlite', () => ({
  pushSchema: vi.fn(),
}));

vi.mock('@/migrator/custom/discovery', () => ({
  discoverMigrations: vi.fn(),
  validateMigrations: vi.fn(),
}));

vi.mock('@/migrator/custom/runner', () => ({
  runCustomMigrations: vi.fn(),
}));

describe('migrateDatabase', () => {
  const applyMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    applyMock.mockResolvedValue(undefined);
    vi.mocked(pushPostgresSchema).mockResolvedValue({
      sqlStatements: [],
      hints: [],
      apply: applyMock,
    });
    vi.mocked(pushMysqlSchema).mockResolvedValue({
      sqlStatements: [],
      hints: [],
      apply: applyMock,
    });
    vi.mocked(pushSqliteSchema).mockResolvedValue({
      sqlStatements: [],
      hints: [],
      apply: applyMock,
    });
    vi.mocked(discoverMigrations).mockReturnValue([]);
    vi.mocked(validateMigrations).mockReturnValue(undefined);
    vi.mocked(runCustomMigrations).mockResolvedValue({
      applied: [],
      skipped: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const getBaseConfig = (engine: 'sqlite' | 'postgres' | 'mysql') =>
    ({
      name: 'test-app',
      infrastructure: {
        database: {
          engine,
          connection: {
            url:
              engine === 'sqlite'
                ? 'test.db'
                : engine === 'mysql'
                  ? 'mysql://localhost:3306/app_db'
                  : 'postgres://localhost/app_db',
          },
        },
      },
      data: {models: {}},
      routes: {},
    }) as unknown as MigratorTestConfig;

  it('pushes schema programmatically for postgres and closes client', async () => {
    const config = getBaseConfig('postgres');
    config.data.models = {
      users: {
        timestamps: true,
        fields: {
          id: {type: 'integer', primaryKey: true},
          email: {type: 'string', nullable: false, unique: true},
        },
      },
    };

    await runMigrate(config);

    expect(pushPostgresSchema).toHaveBeenCalledTimes(1);
    const [imports] = vi.mocked(pushPostgresSchema).mock.calls[0];
    expect(imports).toHaveProperty('users');
    expect(applyMock).toHaveBeenCalledTimes(1);
    expect(pgEndMock).toHaveBeenCalledTimes(1);
  });

  it('pushes schema programmatically for mysql with extracted database name', async () => {
    const config = getBaseConfig('mysql');
    config.data.models = {
      items: {
        timestamps: false,
        fields: {
          id: {type: 'integer', primaryKey: true, autoIncrement: true},
          title: {type: 'string'},
        },
      },
    };

    await runMigrate(config);

    expect(pushMysqlSchema).toHaveBeenCalledTimes(1);
    const [imports, mysqlAdapter, dbName] =
      vi.mocked(pushMysqlSchema).mock.calls[0];
    expect(imports).toHaveProperty('items');
    expect(dbName).toBe('app_db');

    mysqlQueryMock.mockResolvedValueOnce([[{id: 1}], []]);
    const rows = await mysqlAdapter.query('SHOW TABLES');
    expect(rows).toEqual([{id: 1}]);
    expect(mysqlQueryMock).toHaveBeenCalledWith('SHOW TABLES', []);

    mysqlQueryMock.mockResolvedValueOnce([
      [{TABLE_NAME: 'items'}, {TABLE_NAME: '_ross_migrations'}],
      [],
    ]);
    const filteredMysqlRows = await mysqlAdapter.query(
      'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES',
    );
    expect(filteredMysqlRows).toEqual([{TABLE_NAME: 'items'}]);

    expect(applyMock).toHaveBeenCalledTimes(1);
    expect(mysqlEndMock).toHaveBeenCalledTimes(1);
  });

  it('handles invalid mysql connection URL by falling back to empty database name', async () => {
    const config = getBaseConfig('mysql');
    config.infrastructure.database.connection.url = 'not-a-valid-url';

    await runMigrate(config);

    expect(pushMysqlSchema).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      '',
      {table: '_ross_migrations'},
    );
  });

  it('pushes schema programmatically for sqlite and wires query/run/batch', async () => {
    const config = getBaseConfig('sqlite');
    config.data.models = {
      notes: {
        timestamps: false,
        fields: {
          id: {type: 'integer', primaryKey: true},
          body: {type: 'text'},
        },
      },
    };

    await runMigrate(config);

    expect(pushSqliteSchema).toHaveBeenCalledTimes(1);
    const [imports, sqliteAdapter] = vi.mocked(pushSqliteSchema).mock.calls[0];
    expect(imports).toHaveProperty('notes');

    sqliteAllMock.mockReturnValueOnce([{name: 'notes'}]);
    const rows = await sqliteAdapter.query('PRAGMA table_info("notes")');
    expect(rows).toEqual([{name: 'notes'}]);

    sqliteAllMock.mockReturnValueOnce([
      {table: 'notes'},
      {table: '_ross_migrations'},
    ]);
    const filteredSqliteRows = await sqliteAdapter.query(
      'SELECT m.name as "table" FROM sqlite_master AS m',
    );
    expect(filteredSqliteRows).toEqual([{table: 'notes'}]);

    await sqliteAdapter.run('CREATE TABLE t (id INTEGER)');
    expect(sqliteExecMock).toHaveBeenCalledWith('CREATE TABLE t (id INTEGER)');

    await sqliteAdapter.batch(['SELECT 1', 'SELECT 2']);
    expect(sqliteExecMock).toHaveBeenCalledWith('SELECT 1');
    expect(sqliteExecMock).toHaveBeenCalledWith('SELECT 2');

    expect(applyMock).toHaveBeenCalledTimes(1);
    expect(sqliteCloseMock).toHaveBeenCalledTimes(1);
  });

  it('closes database client and rethrows when pushSchema fails', async () => {
    vi.mocked(pushPostgresSchema).mockRejectedValueOnce(
      new Error('Push failed'),
    );
    const config = getBaseConfig('postgres');

    await expect(runMigrate(config)).rejects.toThrow('Push failed');
    expect(pgEndMock).toHaveBeenCalledTimes(1);
  });

  describe('Better Auth model migration', () => {
    it('includes users, sessions, accounts, and verifications when authentication is enabled', async () => {
      const config = getBaseConfig('postgres');
      config.data.models = {};
      config.authentication = {
        enabled: true,
        secret: 'test-secret-with-minimum-32-characters-long',
        trustedOrigins: [],
        delivery: 'cookie',
        session: {
          expiresIn: '7d',
          updateAge: '1d',
          storeInDatabase: true,
          cookie: {secure: false, httpOnly: true, sameSite: 'lax'},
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
        apiKey: {enabled: true},
        mfa: {enabled: true, otpPeriod: '5m'},
        rateLimit: {enabled: false, window: '1m', max: 100},
      };

      const {buildInjectedAuthModels} =
        await import('@/lib/auth/better-auth/models');
      config.data.models = buildInjectedAuthModels({
        authentication: config.authentication,
      });

      await runMigrate(config);

      const [imports] = vi.mocked(pushPostgresSchema).mock.calls[0];
      expect(imports).toHaveProperty('users');
      expect(imports).toHaveProperty('sessions');
      expect(imports).toHaveProperty('accounts');
      expect(imports).toHaveProperty('verifications');
      expect(imports).toHaveProperty('apikeys');
      expect(imports).toHaveProperty('twoFactors');
    });
  });

  describe('custom migrations pipeline', () => {
    it('executes custom migrations sequentially after programmatic push', async () => {
      const callOrder: string[] = [];
      vi.mocked(pushPostgresSchema).mockImplementationOnce(async () => {
        callOrder.push('drizzle-push');
        return {sqlStatements: [], hints: [], apply: applyMock};
      });
      vi.mocked(discoverMigrations).mockImplementationOnce(() => {
        callOrder.push('discover');
        return [{filename: '001.sql'} as unknown as DiscoveredMigration];
      });
      vi.mocked(validateMigrations).mockImplementationOnce(() => {
        callOrder.push('validate');
      });
      vi.mocked(runCustomMigrations).mockImplementationOnce(async () => {
        callOrder.push('run');
        return {applied: [], skipped: []};
      });

      const config = getBaseConfig('postgres');
      config.infrastructure.database.migrations = {
        directory: '/app/migrations',
        dangerouslyAllowDDL: false,
      };

      await runMigrate(config);

      expect(callOrder).toEqual([
        'drizzle-push',
        'discover',
        'validate',
        'run',
      ]);
    });

    it('does not execute custom migrations when programmatic push fails', async () => {
      vi.mocked(pushPostgresSchema).mockRejectedValueOnce(
        new Error('Drizzle push failed'),
      );

      const config = getBaseConfig('postgres');
      config.infrastructure.database.migrations = {
        directory: '/app/migrations',
        dangerouslyAllowDDL: false,
      };

      await expect(runMigrate(config)).rejects.toThrow('Drizzle push failed');

      expect(discoverMigrations).not.toHaveBeenCalled();
      expect(validateMigrations).not.toHaveBeenCalled();
      expect(runCustomMigrations).not.toHaveBeenCalled();
    });
  });

  describe('interactive & max hint passes', () => {
    it('resolves MissingHintsError interactively across postgres, mysql, and sqlite', async () => {
      const missingError = Object.assign(new Error('Missing hints'), {
        code: 'missing_hints',
        missingHints: [
          {
            type: 'rename_or_create',
            kind: 'table',
            entity: ['public', 'notes'],
          },
        ],
      });

      // Postgres interactive
      vi.mocked(pushPostgresSchema)
        .mockRejectedValueOnce(missingError)
        .mockResolvedValueOnce({
          sqlStatements: [],
          hints: [],
          apply: applyMock,
        });
      await migrateDatabase(
        {
          ...getBaseConfig('postgres'),
          data: {
            models: {
              notes: resolveModel({
                fields: {id: {type: 'integer', primaryKey: true}},
              }),
            },
          },
        },
        {interactive: true},
      );

      // MySQL interactive
      vi.mocked(pushMysqlSchema)
        .mockRejectedValueOnce(missingError)
        .mockResolvedValueOnce({
          sqlStatements: [],
          hints: [],
          apply: applyMock,
        });
      await migrateDatabase(
        {
          ...getBaseConfig('mysql'),
          data: {
            models: {
              notes: resolveModel({
                fields: {id: {type: 'integer', primaryKey: true}},
              }),
            },
          },
        },
        {interactive: true},
      );

      // SQLite interactive
      vi.mocked(pushSqliteSchema)
        .mockRejectedValueOnce(missingError)
        .mockResolvedValueOnce({
          sqlStatements: [],
          hints: [],
          apply: applyMock,
        });
      await migrateDatabase(
        {
          ...getBaseConfig('sqlite'),
          data: {
            models: {
              notes: resolveModel({
                fields: {id: {type: 'integer', primaryKey: true}},
              }),
            },
          },
        },
        {interactive: true},
      );
    });

    it('throws when MissingHintsError exceeds MAX_HINT_PASSES with force=true', async () => {
      const missingError = Object.assign(new Error('Missing hints'), {
        code: 'missing_hints',
        missingHints: [
          {
            type: 'rename_or_create',
            kind: 'table',
            entity: ['public', 'notes'],
          },
        ],
      });

      vi.mocked(pushPostgresSchema).mockRejectedValue(missingError);
      await expect(
        migrateDatabase(
          {
            ...getBaseConfig('postgres'),
            data: {
              models: {
                notes: resolveModel({
                  fields: {id: {type: 'integer', primaryKey: true}},
                }),
              },
            },
          },
          {force: true},
        ),
      ).rejects.toThrow(/exceeded maximum hint resolution passes/);
      vi.mocked(pushPostgresSchema).mockReset();
    });
  });
});
