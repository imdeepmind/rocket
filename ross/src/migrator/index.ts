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
import {
  autoResolveMissingHints,
  extractMysqlDatabaseName,
  formatMissingHintsGuidance,
  introspectRenameCandidates,
  isMissingHintsError,
  promptForMissingHints,
} from '@/migrator/hints';

import {createDatabaseClient} from '@/lib/database/client';
import {buildDrizzleSchema} from '@/lib/database/schema';

import {
  DBEngine,
  ResolvedAppConfig,
  ResolvedModelConfig,
} from '@/interfaces/config';
import {
  HintRecord,
  MigrateDatabaseOptions,
  TableQueryFn,
} from '@/interfaces/migrations';

const MAX_HINT_PASSES = 5;

function createTableQueryFn(
  engine: DBEngine,
  dbBuilder: unknown,
): TableQueryFn {
  if (engine === 'postgres') {
    const pgClient = (
      dbBuilder as {
        $client: {
          query: (
            sql: string,
            params?: unknown[],
          ) => Promise<{rows: Array<Record<string, unknown>>}>;
        };
      }
    ).$client;
    return async (sql, params) => {
      const result = await pgClient.query(sql, params ?? []);
      return result.rows;
    };
  }

  if (engine === 'mysql') {
    const pool = (dbBuilder as {$client: MysqlPool}).$client;
    return async (sql, params) => {
      const [rows] = await pool.query(sql, params ?? []);
      return rows as Array<Record<string, unknown>>;
    };
  }

  const sqlite = (dbBuilder as {$client: Database.Database}).$client;
  return async (sql, params) =>
    sqlite.prepare(sql).all(...(params ?? [])) as Array<
      Record<string, unknown>
    >;
}

async function runPushWithHints(
  schemaImports: Record<string, unknown>,
  engine: DBEngine,
  dbUrl: string,
  dbBuilder: unknown,
  hints: HintRecord[],
): Promise<() => Promise<void>> {
  const hintOpts = hints.length > 0 ? {hints} : undefined;

  if (engine === 'postgres') {
    const pgDb = dbBuilder as unknown as NodePgDatabase<Record<string, never>>;
    const {apply} = hintOpts
      ? await pushPostgresSchema(
          schemaImports,
          pgDb,
          undefined,
          undefined,
          hintOpts as never,
        )
      : await pushPostgresSchema(schemaImports, pgDb);
    return apply;
  }

  if (engine === 'mysql') {
    const pool = (dbBuilder as unknown as {$client: MysqlPool}).$client;
    const database = extractMysqlDatabaseName(dbUrl);
    const mysqlClient = {
      query: async <T = unknown>(sql: string, params?: unknown[]) => {
        const [rows] = await pool.query(sql, params ?? []);
        return rows as T[];
      },
    };
    const {apply} = hintOpts
      ? await pushMysqlSchema(
          schemaImports,
          mysqlClient,
          database,
          undefined,
          hintOpts as never,
        )
      : await pushMysqlSchema(schemaImports, mysqlClient, database);
    return apply;
  }

  const sqlite = (dbBuilder as unknown as {$client: Database.Database}).$client;
  const sqliteClient = {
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
  };
  const {apply} = hintOpts
    ? await pushSqliteSchema(
        schemaImports,
        sqliteClient,
        undefined,
        hintOpts as never,
      )
    : await pushSqliteSchema(schemaImports, sqliteClient);
  return apply;
}

async function pushDatabaseSchema(
  models: Record<string, ResolvedModelConfig>,
  engine: DBEngine,
  dbUrl: string,
  options: MigrateDatabaseOptions = {},
): Promise<void> {
  const schema = buildDrizzleSchema(models, engine);
  const db = createDatabaseClient({
    engine,
    url: dbUrl,
    allowDdl: true,
    models,
  });

  const hints: HintRecord[] = [...(options.hints ?? [])];
  const force = Boolean(options.force);
  const interactive =
    options.interactive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);

  try {
    for (let pass = 0; pass < MAX_HINT_PASSES; pass++) {
      try {
        const apply = await runPushWithHints(
          schema.imports,
          engine,
          dbUrl,
          db.builder,
          hints,
        );
        await apply();
        return;
      } catch (error: unknown) {
        if (!isMissingHintsError(error)) {
          throw error;
        }

        if (force) {
          hints.push(...autoResolveMissingHints(error.missingHints));
          continue;
        }

        if (interactive) {
          const queryFn = createTableQueryFn(engine, db.builder);
          const candidates = await introspectRenameCandidates(
            queryFn,
            engine,
            dbUrl,
            models,
            error.missingHints,
          );
          const userChoices = await promptForMissingHints(
            error.missingHints,
            candidates,
          );
          hints.push(...userChoices);
          continue;
        }

        throw new Error(formatMissingHintsGuidance(error.missingHints));
      }
    }

    throw new Error(
      `Migration aborted: exceeded maximum hint resolution passes (${MAX_HINT_PASSES}).`,
    );
  } catch (error: unknown) {
    console.log('Migration failed to run: ', error);
    throw error;
  } finally {
    await db.close();
  }
}

const migrateDatabase = async (
  config: ResolvedAppConfig,
  options: MigrateDatabaseOptions = {},
): Promise<void> => {
  const engine = config.infrastructure.database.engine;
  const models: Record<string, ResolvedModelConfig> = {
    ...config.data.models,
  };

  await pushDatabaseSchema(
    models,
    engine,
    config.infrastructure.database.connection.url,
    options,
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
