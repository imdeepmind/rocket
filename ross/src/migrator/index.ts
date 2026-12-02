import type Database from 'better-sqlite3';
import {pushSchema as pushMysqlSchema} from 'drizzle-kit/payload/mysql';
import {pushSchema as pushPostgresSchema} from 'drizzle-kit/payload/postgres';
import {pushSchema as pushSqliteSchema} from 'drizzle-kit/payload/sqlite';
import type {NodePgDatabase} from 'drizzle-orm/node-postgres';
import type {Pool as MysqlPool} from 'mysql2/promise';

import {
  discoverMigrations,
  validateMigrations,
} from '@/migrator/custom/discovery';
import {runCustomMigrations} from '@/migrator/custom/runner';

import {getSessionModelConfig, SESSION_TABLE_NAME} from '@/lib/auth/session';
import {getActiveUserModel} from '@/lib/auth/up-auth';
import {createDatabaseClient} from '@/lib/database/client';
import {buildDrizzleSchema} from '@/lib/database/schema';

import {
  DBEngine,
  ResolvedAppConfig,
  ResolvedModelConfig,
} from '@/interfaces/config';

function extractMysqlDatabaseName(dbUrl: string): string {
  try {
    return new URL(dbUrl).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
}

async function pushDatabaseSchema(
  models: Record<string, ResolvedModelConfig>,
  engine: DBEngine,
  dbUrl: string,
): Promise<void> {
  const schema = buildDrizzleSchema(models, engine);
  const db = createDatabaseClient({
    engine,
    url: dbUrl,
    allowDdl: true,
    models,
  });

  try {
    if (engine === 'postgres') {
      const {apply} = await pushPostgresSchema(
        schema.imports,
        db.builder as unknown as NodePgDatabase<Record<string, never>>,
      );
      await apply();
    } else if (engine === 'mysql') {
      const pool = (db.builder as unknown as {$client: MysqlPool}).$client;
      const database = extractMysqlDatabaseName(dbUrl);
      const {apply} = await pushMysqlSchema(
        schema.imports,
        {
          query: async <T = unknown>(sql: string, params?: unknown[]) => {
            const [rows] = await pool.query(sql, params ?? []);
            return rows as T[];
          },
        },
        database,
      );
      await apply();
    } else {
      const sqlite = (db.builder as unknown as {$client: Database.Database})
        .$client;
      const {apply} = await pushSqliteSchema(schema.imports, {
        query: async <T = unknown>(sql: string, params?: unknown[]) =>
          sqlite.prepare(sql).all(...(params ?? [])) as T[],
        run: async (sql: string) => {
          sqlite.exec(sql);
        },
        batch: async (statements: string[]) => {
          for (const statement of statements) {
            sqlite.exec(statement);
          }
        },
      });
      await apply();
    }
  } catch (error: unknown) {
    console.log('Migration failed to run: ', error);
    throw error;
  } finally {
    await db.close();
  }
}

const migrateDatabase = async (config: ResolvedAppConfig): Promise<void> => {
  const engine = config.infrastructure.database.engine;
  const models: Record<string, ResolvedModelConfig> = {
    ...config.data.models,
  };

  if (
    config.authentication?.enabled &&
    config.authentication.sessionStorage === 'db' &&
    getActiveUserModel(config)
  ) {
    models[SESSION_TABLE_NAME] = getSessionModelConfig();
  }

  await pushDatabaseSchema(
    models,
    engine,
    config.infrastructure.database.connection.url,
  );

  const migrationsConfig = config.infrastructure.database.migrations;
  if (migrationsConfig?.directory) {
    const dangerouslyAllowDDL = migrationsConfig.dangerouslyAllowDDL;

    const discovered = discoverMigrations({
      migrationsDir: migrationsConfig.directory,
      engine,
      dangerouslyAllowDDL,
    });

    validateMigrations(discovered, dangerouslyAllowDDL);

    await runCustomMigrations({
      migrations: discovered,
      engine,
      connectionUrl: config.infrastructure.database.connection.url,
      dangerouslyAllowDDL,
    });
  }
};

export default migrateDatabase;
