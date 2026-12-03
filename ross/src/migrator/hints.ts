import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline/promises';

import {DBEngine, ResolvedModelConfig} from '@/interfaces/config';
import {
  HintRecord,
  MissingHintItem,
  MissingHintsErrorShape,
  PromptIO,
  RenameOrCreateMissingHint,
  TableQueryFn,
} from '@/interfaces/migrations';

/**
 * Parses `--hints` from either an inline JSON array or a path to a JSON file.
 */
export function parseHintsOption(raw?: string): HintRecord[] {
  if (!raw || raw.trim() === '') {
    return [];
  }

  const trimmed = raw.trim();
  const content = trimmed.startsWith('[')
    ? trimmed
    : fs.readFileSync(path.resolve(trimmed), 'utf-8');

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    throw new Error(
      `Invalid hints JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (
    !Array.isArray(parsed) ||
    parsed.some(
      item => typeof item !== 'object' || item === null || Array.isArray(item),
    )
  ) {
    throw new Error('Invalid hints: expected a JSON array of hint objects');
  }

  return parsed as HintRecord[];
}

/**
 * Type guard for Drizzle Kit's `MissingHintsError`.
 */
export function isMissingHintsError(
  err: unknown,
): err is MissingHintsErrorShape {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const candidate = err as {code?: unknown; missingHints?: unknown};
  return (
    candidate.code === 'missing_hints' && Array.isArray(candidate.missingHints)
  );
}

/**
 * Automatically resolves missing hints for `--force` mode by choosing `create`
 * for `rename_or_create` and confirming `confirm_data_loss`.
 */
export function autoResolveMissingHints(
  missingHints: MissingHintItem[],
): HintRecord[] {
  return missingHints.map(item => {
    if (item.type === 'rename_or_create') {
      return {
        type: 'create',
        kind: item.kind,
        entity: item.entity,
      };
    }
    return {
      type: 'confirm_data_loss',
      kind: item.kind,
      entity: item.entity,
    };
  });
}

function hintKey(item: MissingHintItem): string {
  return `${item.type}:${item.kind}:${item.entity.join('.')}`;
}

export function extractMysqlDatabaseName(dbUrl: string): string {
  try {
    return new URL(dbUrl).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
}

async function fetchExistingTables(
  query: TableQueryFn,
  engine: DBEngine,
  dbUrl: string,
): Promise<string[]> {
  if (engine === 'sqlite') {
    const rows = await query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    return rows
      .map(r => r.name)
      .filter((name): name is string => typeof name === 'string');
  }

  if (engine === 'postgres') {
    const rows = await query(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    return rows
      .map(r => r.name)
      .filter((name): name is string => typeof name === 'string');
  }

  const database = extractMysqlDatabaseName(dbUrl);
  const rows = await query(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?',
    [database],
  );
  return rows
    .map(r => r.name ?? r.TABLE_NAME)
    .filter((name): name is string => typeof name === 'string');
}

async function fetchExistingColumns(
  query: TableQueryFn,
  engine: DBEngine,
  dbUrl: string,
  schemaName: string,
  tableName: string,
): Promise<string[]> {
  if (engine === 'sqlite') {
    const escaped = tableName.replace(/"/g, '""');
    const rows = await query(`PRAGMA table_info("${escaped}")`);
    return rows
      .map(r => r.name)
      .filter((name): name is string => typeof name === 'string');
  }

  if (engine === 'postgres') {
    const rows = await query(
      'SELECT column_name AS name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2',
      [schemaName, tableName],
    );
    return rows
      .map(r => r.name)
      .filter((name): name is string => typeof name === 'string');
  }

  const database = extractMysqlDatabaseName(dbUrl) || schemaName;
  const rows = await query(
    'SELECT column_name AS name FROM information_schema.columns WHERE table_schema = ? AND table_name = ?',
    [database, tableName],
  );
  return rows
    .map(r => r.name ?? r.COLUMN_NAME)
    .filter((name): name is string => typeof name === 'string');
}

/**
 * Queries the target database for deleted tables/columns that could be rename
 * sources for `rename_or_create` hints.
 */
export async function introspectRenameCandidates(
  query: TableQueryFn,
  engine: DBEngine,
  dbUrl: string,
  models: Record<string, ResolvedModelConfig>,
  missingHints: MissingHintItem[],
): Promise<Map<string, string[][]>> {
  const candidates = new Map<string, string[][]>();
  const tableHints = missingHints.filter(
    (h): h is RenameOrCreateMissingHint =>
      h.type === 'rename_or_create' && h.kind === 'table',
  );
  const columnHints = missingHints.filter(
    (h): h is RenameOrCreateMissingHint =>
      h.type === 'rename_or_create' && h.kind === 'column',
  );

  if (tableHints.length > 0) {
    const existingTables = await fetchExistingTables(query, engine, dbUrl);
    const configuredTables = new Set([
      ...Object.keys(models),
      '__drizzle_migrations',
    ]);
    const deletedTables = existingTables.filter(t => !configuredTables.has(t));

    for (const hint of tableHints) {
      const schemaPrefix = hint.entity[0] ?? 'public';
      candidates.set(
        hintKey(hint),
        deletedTables.map(name => [schemaPrefix, name]),
      );
    }
  }

  if (columnHints.length > 0) {
    for (const hint of columnHints) {
      const schemaName = hint.entity[0] ?? 'public';
      const tableName = hint.entity[1];
      if (!tableName) continue;

      const existingCols = await fetchExistingColumns(
        query,
        engine,
        dbUrl,
        schemaName,
        tableName,
      );
      const model = models[tableName];
      const configuredCols = new Set(Object.keys(model?.fields ?? {}));
      if (model?.timestamps) {
        configuredCols.add('created_at');
        configuredCols.add('updated_at');
      }
      const deletedCols = existingCols.filter(c => !configuredCols.has(c));
      candidates.set(
        hintKey(hint),
        deletedCols.map(col => [schemaName, tableName, col]),
      );
    }
  }

  return candidates;
}

/**
 * Interactively prompts the user in a TTY to resolve each missing hint.
 */
export async function promptForMissingHints(
  missingHints: MissingHintItem[],
  candidates: Map<string, string[][]>,
  io?: PromptIO,
): Promise<HintRecord[]> {
  const rl = readline.createInterface({
    input: io?.input ?? process.stdin,
    output: io?.output ?? process.stdout,
  });
  const out = io?.output ?? process.stdout;
  const resolved: HintRecord[] = [];

  try {
    for (const item of missingHints) {
      if (item.type === 'rename_or_create') {
        const entityLabel = item.entity[item.entity.length - 1] ?? '';
        const itemCandidates = candidates.get(hintKey(item)) ?? [];

        out.write(
          `\nSchema change requires a choice for ${item.kind} "${item.entity.join('.')}":\n`,
        );
        out.write(`  1) Create new ${item.kind} "${entityLabel}"\n`);
        itemCandidates.forEach((candidate, idx) => {
          const fromLabel = candidate[candidate.length - 1] ?? '';
          out.write(`  ${idx + 2}) Rename from "${fromLabel}"\n`);
        });

        const maxChoice = 1 + itemCandidates.length;
        let selected: number | undefined;
        while (selected === undefined) {
          const answer = (
            await rl.question(`Select an option [1-${maxChoice}] (default 1): `)
          ).trim();
          if (answer === '') {
            selected = 1;
            break;
          }
          const num = Number(answer);
          if (Number.isInteger(num) && num >= 1 && num <= maxChoice) {
            selected = num;
          } else {
            out.write(`Please enter a number between 1 and ${maxChoice}.\n`);
          }
        }

        if (selected === 1) {
          resolved.push({
            type: 'create',
            kind: item.kind,
            entity: item.entity,
          });
        } else {
          resolved.push({
            type: 'rename',
            kind: item.kind,
            from: itemCandidates[selected - 2],
            to: item.entity,
          });
        }
      } else {
        const reason = item.reason ? ` (${item.reason})` : '';
        out.write(
          `\nData loss warning for ${item.kind} "${item.entity.join('.')}"${reason}.\n`,
        );
        const answer = (
          await rl.question('Confirm data loss and continue? (y/N): ')
        )
          .trim()
          .toLowerCase();
        if (answer !== 'y' && answer !== 'yes') {
          throw new Error('Migration aborted by user.');
        }
        resolved.push({
          type: 'confirm_data_loss',
          kind: item.kind,
          entity: item.entity,
        });
      }
    }
  } finally {
    rl.close();
  }

  return resolved;
}

/**
 * Formats an actionable error message for non-interactive environments.
 */
export function formatMissingHintsGuidance(
  missingHints: MissingHintItem[],
): string {
  const suggested = JSON.stringify(autoResolveMissingHints(missingHints));
  return [
    'Schema changes require hints to resolve in non-interactive mode.',
    `Unresolved hints: ${JSON.stringify(missingHints)}`,
    `Pass --hints '${suggested}' or re-run with --force to auto-create/confirm.`,
  ].join('\n');
}
