import { pushSchema as pushMysqlSchema } from 'drizzle-kit/payload/mysql';
import { pushSchema as pushPostgresSchema } from 'drizzle-kit/payload/postgres';
import { pushSchema as pushSqliteSchema } from 'drizzle-kit/payload/sqlite';
import { discoverMigrations, validateMigrations, } from '../migrator/custom/discovery.js';
import { runCustomMigrations } from '../migrator/custom/runner.js';
import { autoResolveMissingHints, extractMysqlDatabaseName, formatMissingHintsGuidance, introspectRenameCandidates, isMissingHintsError, promptForMissingHints, } from '../migrator/hints.js';
import { createDatabaseClient } from '../lib/database/client.js';
import { buildDrizzleSchema } from '../lib/database/schema.js';
const MAX_HINT_PASSES = 5;
function createTableQueryFn(engine, dbBuilder) {
    if (engine === 'postgres') {
        const pgClient = dbBuilder.$client;
        return async (sql, params) => {
            const result = await pgClient.query(sql, params ?? []);
            return result.rows;
        };
    }
    if (engine === 'mysql') {
        const pool = dbBuilder.$client;
        return async (sql, params) => {
            const [rows] = await pool.query(sql, params ?? []);
            return rows;
        };
    }
    const sqlite = dbBuilder.$client;
    return async (sql, params) => sqlite.prepare(sql).all(...(params ?? []));
}
async function runPushWithHints(schemaImports, managedTables, engine, dbUrl, dbBuilder, hints) {
    const hintOpts = hints.length > 0 ? { hints } : undefined;
    const managedTableSet = new Set(managedTables);
    const migrationsConfig = { table: '_ross_migrations' };
    if (engine === 'postgres') {
        const pgDb = dbBuilder;
        const entitiesConfig = {
            tables: managedTables.length > 0 ? managedTables : ['__ross_none__'],
            schemas: ['public'],
            extensions: [],
            entities: undefined,
        };
        const { apply } = await pushPostgresSchema(schemaImports, pgDb, entitiesConfig, { schema: 'public', ...migrationsConfig }, hintOpts);
        return apply;
    }
    if (engine === 'mysql') {
        const pool = dbBuilder.$client;
        const database = extractMysqlDatabaseName(dbUrl);
        const mysqlClient = {
            query: async (sql, params) => {
                const [rows] = await pool.query(sql, params ?? []);
                const typedRows = rows;
                if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
                    return typedRows.filter(row => typeof row.TABLE_NAME === 'string' &&
                        managedTableSet.has(row.TABLE_NAME));
                }
                return typedRows;
            },
        };
        const { apply } = hintOpts
            ? await pushMysqlSchema(schemaImports, mysqlClient, database, migrationsConfig, hintOpts)
            : await pushMysqlSchema(schemaImports, mysqlClient, database, migrationsConfig);
        return apply;
    }
    const sqlite = dbBuilder.$client;
    const sqliteClient = {
        query: async (sql, params) => {
            const rows = sqlite.prepare(sql).all(...(params ?? []));
            if (sql.includes('sqlite_master')) {
                return rows.filter(row => typeof row.table === 'string' && managedTableSet.has(row.table));
            }
            return rows;
        },
        run: async (sql) => {
            sqlite.exec(sql);
        },
        batch: async (statements) => {
            for (const statement of statements) {
                sqlite.exec(statement);
            }
        },
    };
    const { apply } = hintOpts
        ? await pushSqliteSchema(schemaImports, sqliteClient, migrationsConfig, hintOpts)
        : await pushSqliteSchema(schemaImports, sqliteClient, migrationsConfig);
    return apply;
}
async function pushDatabaseSchema(models, engine, dbUrl, options = {}) {
    const schema = buildDrizzleSchema(models, engine);
    const db = createDatabaseClient({
        engine,
        url: dbUrl,
        allowDdl: true,
        models,
    });
    const hints = [...(options.hints ?? [])];
    const force = Boolean(options.force);
    const interactive = options.interactive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
    try {
        for (let pass = 0; pass < MAX_HINT_PASSES; pass++) {
            try {
                const apply = await runPushWithHints(schema.imports, Object.keys(models), engine, dbUrl, db.builder, hints);
                await apply();
                return;
            }
            catch (error) {
                if (!isMissingHintsError(error)) {
                    throw error;
                }
                if (force) {
                    hints.push(...autoResolveMissingHints(error.missingHints));
                    continue;
                }
                if (interactive) {
                    const queryFn = createTableQueryFn(engine, db.builder);
                    const candidates = await introspectRenameCandidates(queryFn, engine, dbUrl, models, error.missingHints);
                    const userChoices = await promptForMissingHints(error.missingHints, candidates);
                    hints.push(...userChoices);
                    continue;
                }
                throw new Error(formatMissingHintsGuidance(error.missingHints));
            }
        }
        throw new Error(`Migration aborted: exceeded maximum hint resolution passes (${MAX_HINT_PASSES}).`);
    }
    catch (error) {
        console.log('Migration failed to run: ', error);
        throw error;
    }
    finally {
        await db.close();
    }
}
const migrateDatabase = async (config, options = {}) => {
    const engine = config.infrastructure.database.engine;
    const models = {
        ...config.data.models,
    };
    await pushDatabaseSchema(models, engine, config.infrastructure.database.connection.url, options);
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
//# sourceMappingURL=index.js.map