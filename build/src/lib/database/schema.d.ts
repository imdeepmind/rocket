import { AnyMySqlTable } from 'drizzle-orm/mysql-core';
import { AnyPgTable, PgEnum } from 'drizzle-orm/pg-core';
import { AnySQLiteTable } from 'drizzle-orm/sqlite-core';
import { DBEngine, ResolvedModelConfig } from '../../interfaces/config.js';
export type AnyDrizzleTable = AnySQLiteTable | AnyPgTable | AnyMySqlTable;
export interface DrizzleSchemaResult {
    tables: Record<string, AnyDrizzleTable>;
    enums: Record<string, PgEnum<[string, ...string[]]>>;
    imports: Record<string, unknown>;
}
/**
 * Build in-memory Drizzle table and enum definitions from resolved model configs.
 */
export declare function buildDrizzleSchema(models: Record<string, ResolvedModelConfig>, engine: DBEngine): DrizzleSchemaResult;
