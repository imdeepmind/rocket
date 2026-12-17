import { DBEngine } from '../interfaces/config.js';
export interface DiscoveredMigration {
    id: string;
    name: string;
    prefix: number;
    filePath: string;
    content: string;
    checksum: string;
    containsDDL: boolean;
    engine?: DBEngine;
}
export interface DiscoverMigrationsOptions {
    migrationsDir: string;
    engine: DBEngine;
    dangerouslyAllowDDL?: boolean;
}
export interface MigrationHistoryRecord {
    id: string;
    checksum: string;
    contains_ddl: boolean;
    executed_at: string | Date;
}
export interface RunMigrationsOptions {
    migrations: DiscoveredMigration[];
    engine: DBEngine;
    connectionUrl: string;
    dangerouslyAllowDDL?: boolean;
}
export interface MigrationRunResult {
    applied: string[];
    skipped: string[];
}
export interface RenameOrCreateMissingHint {
    type: 'rename_or_create';
    kind: string;
    entity: string[];
}
export interface ConfirmDataLossMissingHint {
    type: 'confirm_data_loss';
    kind: string;
    entity: string[];
    reason?: string;
}
export type MissingHintItem = RenameOrCreateMissingHint | ConfirmDataLossMissingHint;
export interface MissingHintsErrorShape {
    code: 'missing_hints';
    missingHints: MissingHintItem[];
    message?: string;
}
export type HintRecord = Record<string, unknown>;
export interface PromptIO {
    input: NodeJS.ReadableStream;
    output: NodeJS.WritableStream;
}
export type TableQueryFn = (sql: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>;
export interface MigrateDatabaseOptions {
    hints?: HintRecord[];
    force?: boolean;
    interactive?: boolean;
}
