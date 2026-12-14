import {sql} from 'drizzle-orm';
import {
  AnyMySqlTable,
  boolean as mysqlBoolean,
  MySqlColumnBuilder,
  date as mysqlDate,
  datetime as mysqlDatetime,
  double as mysqlDouble,
  mysqlEnum,
  foreignKey as mysqlForeignKey,
  index as mysqlIndex,
  int as mysqlInt,
  json as mysqlJson,
  mysqlTable,
  text as mysqlText,
  uniqueIndex as mysqlUniqueIndex,
  varchar as mysqlVarchar,
} from 'drizzle-orm/mysql-core';
import {
  AnyPgColumnBuilder,
  AnyPgTable,
  boolean as pgBoolean,
  date as pgDate,
  doublePrecision as pgDoublePrecision,
  PgEnum,
  pgEnum,
  foreignKey as pgForeignKey,
  index as pgIndex,
  integer as pgInteger,
  jsonb as pgJsonb,
  serial as pgSerial,
  pgTable,
  text as pgText,
  timestamp as pgTimestamp,
  uniqueIndex as pgUniqueIndex,
  uuid as pgUuid,
} from 'drizzle-orm/pg-core';
import {
  AnySQLiteTable,
  SQLiteColumnBuilder,
  foreignKey as sqliteForeignKey,
  index as sqliteIndex,
  integer as sqliteInteger,
  real as sqliteReal,
  sqliteTable,
  text as sqliteText,
  uniqueIndex as sqliteUniqueIndex,
} from 'drizzle-orm/sqlite-core';

import {resolveModelField} from '@/lib/config/resolve';

import {
  DBEngine,
  ForeignKeyAction,
  ResolvedModelConfig,
  ResolvedModelFieldConfig,
} from '@/interfaces/config';

export type AnyDrizzleTable = AnySQLiteTable | AnyPgTable | AnyMySqlTable;

export interface DrizzleSchemaResult {
  tables: Record<string, AnyDrizzleTable>;
  enums: Record<string, PgEnum<[string, ...string[]]>>;
  imports: Record<string, unknown>;
}

function isRawDefault(value: unknown): value is {raw: string} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'raw' in value &&
    typeof (value as {raw: unknown}).raw === 'string'
  );
}

function withTimestampFields(
  fields: Record<string, ResolvedModelFieldConfig>,
  timestamps: boolean,
  engine: DBEngine,
): Record<string, ResolvedModelFieldConfig> {
  if (!timestamps) {
    return fields;
  }

  const nowDefault =
    engine === 'sqlite'
      ? {raw: "(datetime('now'))"}
      : engine === 'mysql'
        ? {raw: 'CURRENT_TIMESTAMP'}
        : {raw: 'now()'};

  const result = {...fields};

  if (!('created_at' in result)) {
    result.created_at = resolveModelField({
      type: 'datetime',
      nullable: false,
      default: nowDefault,
    });
  }

  if (!('updated_at' in result)) {
    result.updated_at = resolveModelField({
      type: 'datetime',
      nullable: false,
      default: nowDefault,
    });
  }

  return result;
}

function applyCommonModifiers<
  T extends {
    unique: () => T;
    notNull: () => T;
    default: (value: unknown) => T;
  },
>(builder: T, field: ResolvedModelFieldConfig): T {
  let current = builder;
  if (field.unique && !field.primaryKey) {
    current = current.unique();
  }
  if (field.nullable === false) {
    current = current.notNull();
  }
  if (field.default !== undefined) {
    const def = isRawDefault(field.default)
      ? sql.raw(field.default.raw)
      : field.default;
    current = current.default(def);
  }
  return current;
}

function buildSqliteColumn(
  name: string,
  field: ResolvedModelFieldConfig,
): SQLiteColumnBuilder {
  let col: SQLiteColumnBuilder;
  switch (field.type) {
    case 'integer':
      col = sqliteInteger(name);
      break;
    case 'boolean':
      col = sqliteInteger(name, {mode: 'boolean'});
      break;
    case 'datetime':
      col = sqliteInteger(name, {mode: 'timestamp'});
      break;
    case 'decimal':
      col = sqliteReal(name);
      break;
    case 'json':
      col = sqliteText(name, {mode: 'json'});
      break;
    case 'enum':
      col = sqliteText(name, {
        enum: (field.values ?? []) as [string, ...string[]],
      });
      break;
    default:
      col = sqliteText(name);
      break;
  }

  if (field.primaryKey) {
    const pkCol = col as unknown as {
      primaryKey: (cfg?: {autoIncrement?: boolean}) => SQLiteColumnBuilder;
    };
    col = field.autoIncrement
      ? pkCol.primaryKey({autoIncrement: true})
      : pkCol.primaryKey();
  }

  return applyCommonModifiers(
    col as unknown as Parameters<typeof applyCommonModifiers>[0],
    field,
  ) as unknown as SQLiteColumnBuilder;
}

function buildMysqlColumn(
  name: string,
  field: ResolvedModelFieldConfig,
): MySqlColumnBuilder {
  let col: MySqlColumnBuilder;
  switch (field.type) {
    case 'integer':
      col = mysqlInt(name);
      break;
    case 'string':
      col = mysqlVarchar(name, {length: 255});
      break;
    case 'boolean':
      col = mysqlBoolean(name);
      break;
    case 'datetime':
      col = mysqlDatetime(name, {mode: 'string'});
      break;
    case 'decimal':
      col = mysqlDouble(name);
      break;
    case 'date':
      col = mysqlDate(name);
      break;
    case 'json':
      col = mysqlJson(name);
      break;
    case 'enum':
      col = mysqlEnum(name, (field.values ?? []) as [string, ...string[]]);
      break;
    case 'uuid':
      col = mysqlVarchar(name, {length: 36});
      break;
    case 'ulid':
      col = mysqlVarchar(name, {length: 26});
      break;
    default:
      col = mysqlText(name);
      break;
  }

  if (field.primaryKey) {
    const pkCol = col.primaryKey() as unknown as {
      autoincrement?: () => MySqlColumnBuilder;
    };
    col =
      field.autoIncrement && typeof pkCol.autoincrement === 'function'
        ? pkCol.autoincrement()
        : (pkCol as unknown as MySqlColumnBuilder);
  }

  return applyCommonModifiers(
    col as unknown as Parameters<typeof applyCommonModifiers>[0],
    field,
  ) as unknown as MySqlColumnBuilder;
}

function buildPostgresColumn(
  modelName: string,
  name: string,
  field: ResolvedModelFieldConfig,
  enums: Record<string, PgEnum<[string, ...string[]]>>,
): AnyPgColumnBuilder {
  let col: AnyPgColumnBuilder;
  switch (field.type) {
    case 'integer':
      col = field.primaryKey ? pgSerial(name) : pgInteger(name);
      break;
    case 'boolean':
      col = pgBoolean(name);
      break;
    case 'datetime':
      col = pgTimestamp(name);
      break;
    case 'decimal':
      col = pgDoublePrecision(name);
      break;
    case 'date':
      col = pgDate(name);
      break;
    case 'json':
      col = pgJsonb(name);
      break;
    case 'enum': {
      const enumName = `${modelName}_${name}_enum`;
      const pgEnumType = pgEnum(
        enumName,
        (field.values ?? []) as [string, ...string[]],
      );
      enums[enumName] = pgEnumType;
      col = pgEnumType(name);
      break;
    }
    case 'uuid':
      col = pgUuid(name);
      break;
    default:
      col = pgText(name);
      break;
  }

  if (field.primaryKey) {
    col = (
      col as unknown as {primaryKey: () => AnyPgColumnBuilder}
    ).primaryKey();
  }

  return applyCommonModifiers(
    col as unknown as Parameters<typeof applyCommonModifiers>[0],
    field,
  ) as unknown as AnyPgColumnBuilder;
}

function sortModelNamesByDependencies(
  models: Record<string, ResolvedModelConfig>,
): string[] {
  const names = Object.keys(models);
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: string[] = [];

  const visit = (name: string): void => {
    if (visited.has(name) || visiting.has(name)) {
      return;
    }
    visiting.add(name);
    const model = models[name];
    for (const rel of Object.values(model?.relations ?? {})) {
      if (rel.model !== name && rel.model in models) {
        visit(rel.model);
      }
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(name);
  };

  for (const name of names) {
    visit(name);
  }

  return ordered;
}

type ExtraIndexFn = (name: string) => {on: (...cols: never[]) => unknown};
type ExtraForeignKeyFn = (config: {
  name: string;
  columns: [never];
  foreignColumns: [never];
}) => {
  onDelete: (action: ForeignKeyAction) => unknown;
  onUpdate: (action: ForeignKeyAction) => unknown;
};

function buildTableExtras(
  indexes: ResolvedModelConfig['indexes'],
  relations: ResolvedModelConfig['relations'],
  modelName: string,
  tables: Record<string, AnyDrizzleTable>,
  cols: Record<string, never>,
  helpers: {
    indexFn: ExtraIndexFn;
    uniqueIndexFn: ExtraIndexFn;
    foreignKeyFn: ExtraForeignKeyFn;
  },
): unknown[] {
  const extras: unknown[] = [];

  for (const [idxName, idx] of Object.entries(indexes)) {
    const idxCols = idx.fields.map(c => cols[c]);
    extras.push(
      idx.unique
        ? helpers.uniqueIndexFn(idxName).on(...idxCols)
        : helpers.indexFn(idxName).on(...idxCols),
    );
  }

  for (const [relName, rel] of Object.entries(relations)) {
    const target = (rel.model === modelName
      ? cols
      : tables[rel.model]) as unknown as Record<string, never>;
    let fk = helpers.foreignKeyFn({
      name: relName,
      columns: [cols[rel.localField]],
      foreignColumns: [target[rel.foreignField]],
    });
    if (rel.onDelete) {
      fk = fk.onDelete(rel.onDelete) as typeof fk;
    }
    if (rel.onUpdate) {
      fk = fk.onUpdate(rel.onUpdate) as typeof fk;
    }
    extras.push(fk);
  }

  return extras;
}

/**
 * Build in-memory Drizzle table and enum definitions from resolved model configs.
 */
export function buildDrizzleSchema(
  models: Record<string, ResolvedModelConfig>,
  engine: DBEngine,
): DrizzleSchemaResult {
  const tables: Record<string, AnyDrizzleTable> = {};
  const enums: Record<string, PgEnum<[string, ...string[]]>> = {};

  for (const modelName of sortModelNamesByDependencies(models)) {
    const model = models[modelName];
    const fields = withTimestampFields(model.fields, model.timestamps, engine);
    const indexes = model.indexes;
    const relations = model.relations;
    const hasExtras =
      Object.keys(indexes).length > 0 || Object.keys(relations).length > 0;

    if (engine === 'sqlite') {
      const columns: Record<string, SQLiteColumnBuilder> = {};
      for (const [fName, f] of Object.entries(fields)) {
        columns[fName] = buildSqliteColumn(fName, f);
      }

      tables[modelName] = hasExtras
        ? sqliteTable(
            modelName,
            columns,
            t =>
              buildTableExtras(
                indexes,
                relations,
                modelName,
                tables,
                t as unknown as Record<string, never>,
                {
                  indexFn: sqliteIndex as unknown as ExtraIndexFn,
                  uniqueIndexFn: sqliteUniqueIndex as unknown as ExtraIndexFn,
                  foreignKeyFn:
                    sqliteForeignKey as unknown as ExtraForeignKeyFn,
                },
              ) as ReturnType<NonNullable<Parameters<typeof sqliteTable>[2]>>,
          )
        : sqliteTable(modelName, columns);
    } else if (engine === 'mysql') {
      const columns: Record<string, MySqlColumnBuilder> = {};
      for (const [fName, f] of Object.entries(fields)) {
        columns[fName] = buildMysqlColumn(fName, f);
      }

      tables[modelName] = hasExtras
        ? mysqlTable(
            modelName,
            columns,
            t =>
              buildTableExtras(
                indexes,
                relations,
                modelName,
                tables,
                t as unknown as Record<string, never>,
                {
                  indexFn: mysqlIndex as unknown as ExtraIndexFn,
                  uniqueIndexFn: mysqlUniqueIndex as unknown as ExtraIndexFn,
                  foreignKeyFn: mysqlForeignKey as unknown as ExtraForeignKeyFn,
                },
              ) as ReturnType<NonNullable<Parameters<typeof mysqlTable>[2]>>,
          )
        : mysqlTable(modelName, columns);
    } else {
      const columns: Record<string, AnyPgColumnBuilder> = {};
      for (const [fName, f] of Object.entries(fields)) {
        columns[fName] = buildPostgresColumn(modelName, fName, f, enums);
      }

      tables[modelName] = hasExtras
        ? pgTable(
            modelName,
            columns,
            t =>
              buildTableExtras(
                indexes,
                relations,
                modelName,
                tables,
                t as unknown as Record<string, never>,
                {
                  indexFn: pgIndex as unknown as ExtraIndexFn,
                  uniqueIndexFn: pgUniqueIndex as unknown as ExtraIndexFn,
                  foreignKeyFn: pgForeignKey as unknown as ExtraForeignKeyFn,
                },
              ) as unknown as ReturnType<
                NonNullable<Parameters<typeof pgTable>[2]>
              >,
          )
        : pgTable(modelName, columns);
    }
  }

  return {
    tables,
    enums,
    imports: {
      ...enums,
      ...tables,
    },
  };
}
