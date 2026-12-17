import { DBEngine, ResolvedModelConfig } from '../interfaces/config.js';
import { HintRecord, MissingHintItem, MissingHintsErrorShape, PromptIO, TableQueryFn } from '../interfaces/migrations.js';
/**
 * Parses `--hints` from either an inline JSON array or a path to a JSON file.
 */
export declare function parseHintsOption(raw?: string): HintRecord[];
/**
 * Type guard for Drizzle Kit's `MissingHintsError`.
 */
export declare function isMissingHintsError(err: unknown): err is MissingHintsErrorShape;
/**
 * Automatically resolves missing hints for `--force` mode by choosing `create`
 * for `rename_or_create` and confirming `confirm_data_loss`.
 */
export declare function autoResolveMissingHints(missingHints: MissingHintItem[]): HintRecord[];
export declare function extractMysqlDatabaseName(dbUrl: string): string;
/**
 * Queries the target database for deleted tables/columns that could be rename
 * sources for `rename_or_create` hints.
 */
export declare function introspectRenameCandidates(query: TableQueryFn, engine: DBEngine, dbUrl: string, models: Record<string, ResolvedModelConfig>, missingHints: MissingHintItem[]): Promise<Map<string, string[][]>>;
/**
 * Interactively prompts the user in a TTY to resolve each missing hint.
 */
export declare function promptForMissingHints(missingHints: MissingHintItem[], candidates: Map<string, string[][]>, io?: PromptIO): Promise<HintRecord[]>;
/**
 * Formats an actionable error message for non-interactive environments.
 */
export declare function formatMissingHintsGuidance(missingHints: MissingHintItem[]): string;
