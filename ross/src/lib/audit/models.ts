import {
  AuditOptionalField,
  DBEngine,
  ModelFieldConfig,
  ResolvedModelConfig,
  ResolvedModelFieldConfig,
} from '@/interfaces/config';

const INJECTED_AUDIT_MODEL = Symbol('ross.injectedAuditModel');

export const AUDIT_LOG_MODEL = 'audit_logs';

export const DEFAULT_AUDIT_FIELDS: readonly AuditOptionalField[] = [
  'apiIdentifier',
  'resource',
  'resourceId',
  'actorId',
  'actorEmail',
  'ipAddress',
  'userAgent',
  'durationMs',
] as const;

export function isInjectedAuditModel(model: unknown): boolean {
  return (
    typeof model === 'object' &&
    model !== null &&
    Boolean((model as Record<symbol, unknown>)[INJECTED_AUDIT_MODEL])
  );
}

function makeField(field: ModelFieldConfig): ResolvedModelFieldConfig {
  return {
    type: field.type,
    primaryKey: field.primaryKey ?? false,
    autoIncrement: field.autoIncrement ?? false,
    nullable: field.nullable ?? true,
    unique: field.unique ?? false,
    secret: field.secret ?? false,
    apis: field.apis ? [...field.apis] : [],
    query: field.query ? [...field.query] : [],
    aggregations: field.aggregations ? [...field.aggregations] : [],
    ...(field.default !== undefined ? {default: field.default} : {}),
    ...(field.values !== undefined ? {values: [...field.values]} : {}),
  };
}

function getNowDefault(engine: DBEngine): {raw: string} {
  if (engine === 'sqlite') {
    return {raw: "(datetime('now'))"};
  }
  if (engine === 'mysql') {
    return {raw: 'CURRENT_TIMESTAMP'};
  }
  return {raw: 'now()'};
}

/**
 * Build the injected `audit_logs` model with default ROSS APIs enabled so
 * callers can query audit entries through standard endpoints and enforce
 * access via RBAC.
 */
export function buildAuditLogModel(engine: DBEngine): ResolvedModelConfig {
  const resolved: ResolvedModelConfig = {
    timestamps: false,
    disableModelAPIs: false,
    fields: {
      id: makeField({
        type: 'integer',
        primaryKey: true,
        autoIncrement: true,
        nullable: false,
      }),
      operation: makeField({
        type: 'enum',
        values: ['read', 'write', 'update', 'delete'],
        nullable: false,
        apis: ['index'],
        query: ['eq', 'ne', 'in', 'not_in'],
        aggregations: ['count', 'frequency'],
      }),
      method: makeField({
        type: 'string',
        nullable: false,
        apis: ['index'],
        query: ['eq', 'in'],
      }),
      path: makeField({
        type: 'text',
        nullable: false,
      }),
      apiIdentifier: makeField({
        type: 'string',
        nullable: true,
        apis: ['search', 'index'],
        query: ['eq', 'in'],
      }),
      resource: makeField({
        type: 'string',
        nullable: true,
        apis: ['index'],
        query: ['eq', 'in'],
        aggregations: ['count'],
      }),
      resourceId: makeField({
        type: 'string',
        nullable: true,
        apis: ['index'],
        query: ['eq'],
      }),
      actorId: makeField({
        type: 'string',
        nullable: true,
        apis: ['index'],
        query: ['eq', 'in'],
        aggregations: ['count'],
      }),
      actorEmail: makeField({
        type: 'string',
        nullable: true,
        apis: ['index'],
        query: ['eq'],
      }),
      statusCode: makeField({
        type: 'integer',
        nullable: false,
        apis: ['index'],
        query: ['eq', 'ne', 'gte', 'lte', 'in', 'sort'],
        aggregations: ['count'],
      }),
      ipAddress: makeField({
        type: 'string',
        nullable: true,
        query: ['eq'],
      }),
      userAgent: makeField({
        type: 'text',
        nullable: true,
      }),
      durationMs: makeField({
        type: 'integer',
        nullable: true,
        query: ['lt', 'lte', 'gt', 'gte', 'sort'],
      }),
      createdAt: makeField({
        type: 'datetime',
        nullable: false,
        default: getNowDefault(engine),
        query: ['lt', 'lte', 'gt', 'gte', 'sort'],
      }),
    },
    indexes: {
      idx_audit_logs_operation: {fields: ['operation'], unique: false},
      idx_audit_logs_resource: {fields: ['resource'], unique: false},
      idx_audit_logs_actorId: {fields: ['actorId'], unique: false},
      idx_audit_logs_statusCode: {fields: ['statusCode'], unique: false},
      idx_audit_logs_createdAt: {fields: ['createdAt'], unique: false},
    },
    relations: {},
  };

  Object.defineProperty(resolved, INJECTED_AUDIT_MODEL, {
    value: true,
    enumerable: false,
    configurable: true,
  });

  return resolved;
}
