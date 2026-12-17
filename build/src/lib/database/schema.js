import { sql } from 'drizzle-orm';
import { boolean as mysqlBoolean, date as mysqlDate, datetime as mysqlDatetime, double as mysqlDouble, mysqlEnum, foreignKey as mysqlForeignKey, index as mysqlIndex, int as mysqlInt, json as mysqlJson, mysqlTable, text as mysqlText, uniqueIndex as mysqlUniqueIndex, varchar as mysqlVarchar, } from 'drizzle-orm/mysql-core';
import { boolean as pgBoolean, date as pgDate, doublePrecision as pgDoublePrecision, pgEnum, foreignKey as pgForeignKey, index as pgIndex, integer as pgInteger, jsonb as pgJsonb, serial as pgSerial, pgTable, text as pgText, timestamp as pgTimestamp, uniqueIndex as pgUniqueIndex, uuid as pgUuid, } from 'drizzle-orm/pg-core';
import { foreignKey as sqliteForeignKey, index as sqliteIndex, integer as sqliteInteger, real as sqliteReal, sqliteTable, text as sqliteText, uniqueIndex as sqliteUniqueIndex, } from 'drizzle-orm/sqlite-core';
import { resolveModelField } from '../../lib/config/resolve.js';
function isRawDefault(value) {
    return (typeof value === 'object' &&
        value !== null &&
        'raw' in value &&
        typeof value.raw === 'string');
}
function withTimestampFields(fields, timestamps, engine) {
    if (!timestamps) {
        return fields;
    }
    const nowDefault = engine === 'sqlite'
        ? { raw: "(datetime('now'))" }
        : engine === 'mysql'
            ? { raw: 'CURRENT_TIMESTAMP' }
            : { raw: 'now()' };
    const result = { ...fields };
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
function applyCommonModifiers(builder, field) {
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
function buildSqliteColumn(name, field) {
    let col;
    switch (field.type) {
        case 'integer':
            col = sqliteInteger(name);
            break;
        case 'boolean':
            col = sqliteInteger(name, { mode: 'boolean' });
            break;
        case 'datetime':
            col = sqliteInteger(name, { mode: 'timestamp' });
            break;
        case 'decimal':
            col = sqliteReal(name);
            break;
        case 'json':
            col = sqliteText(name, { mode: 'json' });
            break;
        case 'enum':
            col = sqliteText(name, {
                enum: (field.values ?? []),
            });
            break;
        default:
            col = sqliteText(name);
            break;
    }
    if (field.primaryKey) {
        const pkCol = col;
        col = field.autoIncrement
            ? pkCol.primaryKey({ autoIncrement: true })
            : pkCol.primaryKey();
    }
    return applyCommonModifiers(col, field);
}
function buildMysqlColumn(name, field) {
    let col;
    switch (field.type) {
        case 'integer':
            col = mysqlInt(name);
            break;
        case 'string':
            col = mysqlVarchar(name, { length: 255 });
            break;
        case 'boolean':
            col = mysqlBoolean(name);
            break;
        case 'datetime':
            col = mysqlDatetime(name, { mode: 'string' });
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
            col = mysqlEnum(name, (field.values ?? []));
            break;
        case 'uuid':
            col = mysqlVarchar(name, { length: 36 });
            break;
        case 'ulid':
            col = mysqlVarchar(name, { length: 26 });
            break;
        default:
            col = mysqlText(name);
            break;
    }
    if (field.primaryKey) {
        const pkCol = col.primaryKey();
        col =
            field.autoIncrement && typeof pkCol.autoincrement === 'function'
                ? pkCol.autoincrement()
                : pkCol;
    }
    return applyCommonModifiers(col, field);
}
function buildPostgresColumn(modelName, name, field, enums) {
    let col;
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
            const pgEnumType = pgEnum(enumName, (field.values ?? []));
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
        col = col.primaryKey();
    }
    return applyCommonModifiers(col, field);
}
function sortModelNamesByDependencies(models) {
    const names = Object.keys(models);
    const visited = new Set();
    const visiting = new Set();
    const ordered = [];
    const visit = (name) => {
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
function buildTableExtras(indexes, relations, modelName, tables, cols, helpers) {
    const extras = [];
    for (const [idxName, idx] of Object.entries(indexes)) {
        const idxCols = idx.fields.map(c => cols[c]);
        extras.push(idx.unique
            ? helpers.uniqueIndexFn(idxName).on(...idxCols)
            : helpers.indexFn(idxName).on(...idxCols));
    }
    for (const [relName, rel] of Object.entries(relations)) {
        const target = (rel.model === modelName
            ? cols
            : tables[rel.model]);
        let fk = helpers.foreignKeyFn({
            name: relName,
            columns: [cols[rel.localField]],
            foreignColumns: [target[rel.foreignField]],
        });
        if (rel.onDelete) {
            fk = fk.onDelete(rel.onDelete);
        }
        if (rel.onUpdate) {
            fk = fk.onUpdate(rel.onUpdate);
        }
        extras.push(fk);
    }
    return extras;
}
/**
 * Build in-memory Drizzle table and enum definitions from resolved model configs.
 */
export function buildDrizzleSchema(models, engine) {
    const tables = {};
    const enums = {};
    for (const modelName of sortModelNamesByDependencies(models)) {
        const model = models[modelName];
        const fields = withTimestampFields(model.fields, model.timestamps, engine);
        const indexes = model.indexes;
        const relations = model.relations;
        const hasExtras = Object.keys(indexes).length > 0 || Object.keys(relations).length > 0;
        if (engine === 'sqlite') {
            const columns = {};
            for (const [fName, f] of Object.entries(fields)) {
                columns[fName] = buildSqliteColumn(fName, f);
            }
            tables[modelName] = hasExtras
                ? sqliteTable(modelName, columns, t => buildTableExtras(indexes, relations, modelName, tables, t, {
                    indexFn: sqliteIndex,
                    uniqueIndexFn: sqliteUniqueIndex,
                    foreignKeyFn: sqliteForeignKey,
                }))
                : sqliteTable(modelName, columns);
        }
        else if (engine === 'mysql') {
            const columns = {};
            for (const [fName, f] of Object.entries(fields)) {
                columns[fName] = buildMysqlColumn(fName, f);
            }
            tables[modelName] = hasExtras
                ? mysqlTable(modelName, columns, t => buildTableExtras(indexes, relations, modelName, tables, t, {
                    indexFn: mysqlIndex,
                    uniqueIndexFn: mysqlUniqueIndex,
                    foreignKeyFn: mysqlForeignKey,
                }))
                : mysqlTable(modelName, columns);
        }
        else {
            const columns = {};
            for (const [fName, f] of Object.entries(fields)) {
                columns[fName] = buildPostgresColumn(modelName, fName, f, enums);
            }
            tables[modelName] = hasExtras
                ? pgTable(modelName, columns, t => buildTableExtras(indexes, relations, modelName, tables, t, {
                    indexFn: pgIndex,
                    uniqueIndexFn: pgUniqueIndex,
                    foreignKeyFn: pgForeignKey,
                }))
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
//# sourceMappingURL=schema.js.map