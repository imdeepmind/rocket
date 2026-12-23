import * as path from 'path';

import {
  AUDIT_LOG_MODEL,
  buildAuditLogModel,
  DEFAULT_AUDIT_FIELDS,
} from '@/lib/audit/models';
import {
  buildInjectedAuthModels,
  getLockedUserFields,
  INTERNAL_AUTH_MODELS,
} from '@/lib/auth/better-auth/models';
import {
  buildStorageObjectsModel,
  INTERNAL_STORAGE_MODEL,
} from '@/lib/storage/models';

import {CLIOptions, HTTPMethod, Mode} from '@/interfaces';
import {
  ApisConfig,
  AppConfigInput,
  ApplicationConfigInput,
  AuditConfigInput,
  AuthenticationConfigInput,
  CacheDbConfig,
  CustomEndpointConfig,
  DBEngine,
  DocsConfigInput,
  DocsInfoConfig,
  ModelConfigInput,
  ModelFieldConfig,
  ModelIndexConfig,
  ModelRelationConfig,
  RbacConfig,
  ResolvedAppConfig,
  ResolvedApplicationConfig,
  ResolvedAuditConfig,
  ResolvedAuthenticationConfig,
  ResolvedDatabaseConfig,
  ResolvedDataConfig,
  ResolvedDocsConfig,
  ResolvedInfrastructureConfig,
  ResolvedModelConfig,
  ResolvedModelFieldConfig,
  ResolvedModelIndexConfig,
  ResolvedModelRelationConfig,
  StorageConfig,
  WebhookConfig,
} from '@/interfaces/config';

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_LOG_LEVEL = 'info';

export const DEFAULT_RATE_LIMIT = {
  enabled: false,
  max: 100,
  timeWindow: '1m',
  rateLimitHealthAPI: false,
} as const;

export const DEFAULT_CORS = {
  enabled: false,
  origins: [] as string[],
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'] as (
    | HTTPMethod
    | 'HEAD'
    | 'OPTIONS'
  )[],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'] as string[],
  exposedHeaders: [] as string[],
  credentials: false,
  maxAge: 86400,
  routes: [] as string[],
} as const;

export const DEFAULT_DOCS_PATH = '/docs';

export const DEFAULT_DOCS_VERSION = '1.0.0';

/** Docs are enabled by default in dev and disabled in prod. */
export const DEFAULT_DOCS_ENABLED: Record<Mode, boolean> = {
  dev: true,
  prod: false,
} as const;

export const DEFAULT_DB_TIMEOUT = 10000;

export const DEFAULT_CACHE_TIMEOUT = 10000;

export const DEFAULT_HEALTH_CHECK = {
  enabled: true,
  path: '/api/health',
} as const;

export const DEFAULT_SQLITE_URL = './database.db';

/** Database filled in when `infrastructure.database` is absent in dev. */
export const DEFAULT_DEV_DATABASE = {
  engine: 'sqlite',
  connection: {url: DEFAULT_SQLITE_URL},
  timeout: DEFAULT_DB_TIMEOUT,
} as const;

/** Resolved shape used whenever no Redis cache is configured. */
export const DEFAULT_MEMORY_CACHE = {engine: 'memory'} as const;

export const DEFAULT_SESSION_EXPIRES_IN = '7d';

export const DEFAULT_SESSION_UPDATE_AGE = '1d';

export const DEFAULT_OTP_PERIOD = '5m';

export const DEFAULT_MIN_PASSWORD_LENGTH = 8;

export const DEFAULT_MAX_PASSWORD_LENGTH = 128;

export const DEFAULT_AUTH_RATE_LIMIT_WINDOW = 60;

export const DEFAULT_AUTH_RATE_LIMIT_MAX = 100;

/** Boolean template merged into every resolved model field. */
export const DEFAULT_MODEL_FIELD = {
  primaryKey: false,
  autoIncrement: false,
  nullable: true,
  unique: false,
  secret: false,
} as const;

/** Resolved authentication shape when auth is absent or disabled. */
export const DEFAULT_AUTH_DISABLED = {enabled: false} as const;

/** Resolved RBAC shape when rbac is absent or disabled. */
export const DEFAULT_RBAC_DISABLED = {enabled: false} as const;

/** Resolved audit shape when audit is absent or disabled. */
export const DEFAULT_AUDIT_DISABLED = {enabled: false} as const;

/** Default variant segment when `dangerouslyOverrideDefaultVariant` is unset. */
export const DEFAULT_VARIANT = 'v1';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Deep-clone a value. Config values are JSON-safe, but structuredClone also
 * tolerates rich programmatic payloads the JSON schema allows.
 */
function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Error for invalid configuration emerging from resolution (e.g. a required
 * infrastructure section is missing in prod mode).
 */
export class ConfigError extends Error {
  constructor(message: string) {
    super(`Config error: ${message}`);
    this.name = 'ConfigError';
  }
}

// ---------------------------------------------------------------------------
// Application
// ---------------------------------------------------------------------------

export function resolveApplication(
  input: ApplicationConfigInput = {},
  cliOptions?: CLIOptions,
): ResolvedApplicationConfig {
  const logLevel =
    cliOptions?.verbose === true
      ? 'trace'
      : (input.logLevel ?? DEFAULT_LOG_LEVEL);

  return {
    name: input.name as string,
    baseURL: input.baseURL as string,
    logLevel,
    rateLimit: {
      enabled: input.rateLimit?.enabled ?? DEFAULT_RATE_LIMIT.enabled,
      max: input.rateLimit?.max ?? DEFAULT_RATE_LIMIT.max,
      timeWindow: input.rateLimit?.timeWindow ?? DEFAULT_RATE_LIMIT.timeWindow,
      rateLimitHealthAPI:
        input.rateLimit?.rateLimitHealthAPI ??
        DEFAULT_RATE_LIMIT.rateLimitHealthAPI,
    },
    cors: {
      enabled: input.cors?.enabled ?? DEFAULT_CORS.enabled,
      origins: input.cors?.origins
        ? [...input.cors.origins]
        : [...DEFAULT_CORS.origins],
      methods: input.cors?.methods
        ? [...input.cors.methods]
        : [...DEFAULT_CORS.methods],
      allowedHeaders: input.cors?.allowedHeaders
        ? [...input.cors.allowedHeaders]
        : [...DEFAULT_CORS.allowedHeaders],
      exposedHeaders: input.cors?.exposedHeaders
        ? [...input.cors.exposedHeaders]
        : [...DEFAULT_CORS.exposedHeaders],
      credentials: input.cors?.credentials ?? DEFAULT_CORS.credentials,
      maxAge: input.cors?.maxAge ?? DEFAULT_CORS.maxAge,
      routes: input.cors?.routes
        ? [...input.cors.routes]
        : [...DEFAULT_CORS.routes],
    },
    dangerouslyOverrideDefaultVariant:
      input.dangerouslyOverrideDefaultVariant ?? DEFAULT_VARIANT,
    magicVariables: input.magicVariables ? clone(input.magicVariables) : {},
    healthCheck: {
      enabled: input.healthCheck?.enabled ?? DEFAULT_HEALTH_CHECK.enabled,
      path: input.healthCheck?.path ?? DEFAULT_HEALTH_CHECK.path,
    },
  };
}

// ---------------------------------------------------------------------------
// Docs
// ---------------------------------------------------------------------------

export function resolveDocs(
  input: DocsConfigInput = {},
  mode: Mode,
  applicationName: string,
): ResolvedDocsConfig {
  const openapi = input.openapi ?? {};

  const info = (openapi.info ?? {}) as Partial<DocsInfoConfig>;

  const resolvedInfo: DocsInfoConfig = {
    title: info.title ?? applicationName,
    version: info.version ?? DEFAULT_DOCS_VERSION,
  };

  // Docs metadata stays optional and is never materialised.
  if ('description' in info) resolvedInfo.description = info.description;
  if ('termsOfService' in info)
    resolvedInfo.termsOfService = info.termsOfService;
  if ('contact' in info) resolvedInfo.contact = clone(info.contact);
  if ('license' in info) resolvedInfo.license = clone(info.license);

  return {
    openapi: {
      enabled: openapi.enabled ?? DEFAULT_DOCS_ENABLED[mode],
      path: openapi.path ?? DEFAULT_DOCS_PATH,
      info: resolvedInfo,
    },
  };
}

// ---------------------------------------------------------------------------
// Infrastructure
// ---------------------------------------------------------------------------

export function resolveInfrastructure(
  infrastructure: AppConfigInput['infrastructure'],
  mode: Mode,
  configDir?: string,
  cliOptions?: CLIOptions,
): ResolvedInfrastructureConfig {
  const database = infrastructure?.database;

  let resolvedDatabase: ResolvedDatabaseConfig;

  if (database) {
    resolvedDatabase = {
      engine: database.engine,
      connection: {url: database.connection.url},
      timeout: database.timeout ?? DEFAULT_DB_TIMEOUT,
    };

    if (database.migrations) {
      const baseDir = configDir ?? process.cwd();
      const dangerouslyAllowDDL =
        (cliOptions &&
          'dangerouslyAllowDdl' in cliOptions &&
          Boolean(cliOptions.dangerouslyAllowDdl)) ||
        Boolean(database.migrations.dangerouslyAllowDDL);

      resolvedDatabase.migrations = {
        directory: path.resolve(baseDir, database.migrations.directory),
        dangerouslyAllowDDL,
      };
    }
  } else if (mode !== 'prod') {
    resolvedDatabase = {...DEFAULT_DEV_DATABASE};
  } else {
    throw new ConfigError('infrastructure.database is required in prod mode');
  }

  const storage = resolveStorage(infrastructure?.storage);

  return {
    database: resolvedDatabase,
    cache: resolveCache(infrastructure?.cache),
    ...(storage ? {storage} : {}),
  };
}

function resolveCache(
  cache: CacheDbConfig | undefined,
): ResolvedInfrastructureConfig['cache'] {
  if (!cache || cache.engine === 'memory') {
    return {...DEFAULT_MEMORY_CACHE};
  }

  return {
    engine: cache.engine,
    connection: {url: cache.connection?.url as string},
    timeout: cache.timeout ?? DEFAULT_CACHE_TIMEOUT,
  };
}

function resolveStorage(
  storage: StorageConfig | undefined,
): ResolvedInfrastructureConfig['storage'] {
  if (!storage) {
    return undefined;
  }

  return {
    engine: storage.engine,
    access: storage.access,
    connection: clone(storage.connection),
    ...(storage.publicBaseUrl !== undefined
      ? {publicBaseUrl: storage.publicBaseUrl}
      : {}),
    presignedUrlExpiresIn: storage.presignedUrlExpiresIn ?? '15m',
  };
}

// ---------------------------------------------------------------------------
// Data / models / fields
// ---------------------------------------------------------------------------

export function resolveModelField(
  field: ModelFieldConfig,
): ResolvedModelFieldConfig {
  const resolved: ResolvedModelFieldConfig = {
    type: field.type,
    primaryKey: field.primaryKey ?? DEFAULT_MODEL_FIELD.primaryKey,
    autoIncrement: field.autoIncrement ?? DEFAULT_MODEL_FIELD.autoIncrement,
    nullable: field.nullable ?? DEFAULT_MODEL_FIELD.nullable,
    unique: field.unique ?? DEFAULT_MODEL_FIELD.unique,
    secret: field.secret ?? DEFAULT_MODEL_FIELD.secret,
    apis: field.apis ? [...field.apis] : [],
    query: field.query ? [...field.query] : [],
    aggregations: field.aggregations ? [...field.aggregations] : [],
  };

  // `values` / `default` / `file` stay optional and are never materialised.
  if ('default' in field) resolved.default = clone(field.default);
  if ('values' in field) resolved.values = [...(field.values ?? [])];
  if (field.file !== undefined) resolved.file = clone(field.file);

  return resolved;
}

export function resolveModelIndex(
  index: ModelIndexConfig,
): ResolvedModelIndexConfig {
  return {
    fields: [...index.fields],
    unique: index.unique ?? false,
  };
}

export function resolveModelRelation(
  relation: ModelRelationConfig,
): ResolvedModelRelationConfig {
  return {
    type: relation.type,
    model: relation.model,
    localField: relation.localField,
    foreignField: relation.foreignField,
    ...(relation.onDelete !== undefined ? {onDelete: relation.onDelete} : {}),
    ...(relation.onUpdate !== undefined ? {onUpdate: relation.onUpdate} : {}),
  };
}

export function resolveModel(model: ModelConfigInput): ResolvedModelConfig {
  const resolved: ResolvedModelConfig = {
    timestamps: model.timestamps ?? false,
    disableModelAPIs: model.disableModelAPIs ?? false,
    fields: Object.fromEntries(
      Object.entries(model.fields ?? {}).map(([name, field]) => [
        name,
        resolveModelField(field),
      ]),
    ),
    indexes: Object.fromEntries(
      Object.entries(model.indexes ?? {}).map(([name, index]) => [
        name,
        resolveModelIndex(index),
      ]),
    ),
    relations: Object.fromEntries(
      Object.entries(model.relations ?? {}).map(([name, relation]) => [
        name,
        resolveModelRelation(relation),
      ]),
    ),
  };

  // `validation` stays optional and is never materialised.
  if ('validation' in model)
    resolved.validation = clone(model.validation) as Record<string, unknown>;

  return resolved;
}

export function resolveData(
  data: AppConfigInput['data'],
  authentication?: ResolvedAuthenticationConfig,
  rbac?: RbacConfig,
  audit?: ResolvedAuditConfig,
  engine: DBEngine = 'sqlite',
): ResolvedDataConfig {
  const resolvedModels: Record<string, ResolvedModelConfig> =
    Object.fromEntries(
      Object.entries(data?.models ?? {}).map(([name, model]) => [
        name,
        resolveModel(model),
      ]),
    );

  if (authentication?.enabled) {
    for (const modelName of Object.keys(resolvedModels)) {
      if (INTERNAL_AUTH_MODELS.has(modelName)) {
        throw new ConfigError(
          `/data/models/${modelName}: model name "${modelName}" is reserved when authentication is enabled`,
        );
      }
    }

    const rawUserOverride = data?.models?.users;
    const userOverride = resolvedModels.users;
    if (userOverride) {
      if (rawUserOverride?.disableModelAPIs === undefined) {
        userOverride.disableModelAPIs = true;
      }
      const lockedFields = getLockedUserFields(authentication);
      for (const fieldName of Object.keys(userOverride.fields)) {
        if (lockedFields.has(fieldName)) {
          throw new ConfigError(
            `/data/models/users/fields/${fieldName}: core auth field "${fieldName}" cannot be overridden`,
          );
        }
      }
    }

    Object.assign(
      resolvedModels,
      buildInjectedAuthModels({
        authentication,
        rbac,
        userOverride,
      }),
    );
  }

  if (audit?.enabled) {
    if (AUDIT_LOG_MODEL in resolvedModels) {
      throw new ConfigError(
        `/data/models/${AUDIT_LOG_MODEL}: model name "${AUDIT_LOG_MODEL}" is reserved when audit is enabled`,
      );
    }

    resolvedModels[AUDIT_LOG_MODEL] = buildAuditLogModel(engine);
  }

  return {
    models: resolvedModels,
  };
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

export function resolveAuthentication(
  input: AuthenticationConfigInput | undefined,
): ResolvedAuthenticationConfig {
  if (input === undefined) {
    return {...DEFAULT_AUTH_DISABLED};
  }

  return structuredClone(input) as ResolvedAuthenticationConfig;
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

export function resolveWebhook(webhook: WebhookConfig): WebhookConfig {
  return {
    url: webhook.url,
    data: webhook.data ? clone(webhook.data) : [],
    triggerOnRequest: webhook.triggerOnRequest ?? false,
    triggerOnResponse: webhook.triggerOnResponse ?? false,
  };
}

// ---------------------------------------------------------------------------
// RBAC
// ---------------------------------------------------------------------------

export function resolveRbac(input?: RbacConfig): RbacConfig {
  if (!input || input.enabled !== true) {
    return {...DEFAULT_RBAC_DISABLED};
  }

  return clone(input);
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export function resolveAudit(input?: AuditConfigInput): ResolvedAuditConfig {
  if (!input || input.enabled !== true) {
    return {...DEFAULT_AUDIT_DISABLED};
  }

  return {
    enabled: true,
    operations: input.operations ? [...input.operations] : [],
    fields: input.fields ? [...input.fields] : [...DEFAULT_AUDIT_FIELDS],
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export interface ResolveConfigOptions {
  mode: Mode;
  configDir?: string;
  cliOptions?: CLIOptions;
}

/**
 * Resolve a sparse, user-facing `AppConfigInput` into a dense
 * `ResolvedAppConfig`.
 *
 * Pure: the input is never mutated and the resolved config never shares
 * references with the input.
 */
export function resolveConfig(
  raw: AppConfigInput,
  {mode, configDir, cliOptions}: ResolveConfigOptions,
): ResolvedAppConfig {
  const application = resolveApplication(raw.application, cliOptions);
  const authentication = resolveAuthentication(raw.authentication);
  const rbac = resolveRbac(raw.rbac);
  const audit = resolveAudit(raw.audit);

  const infrastructure = resolveInfrastructure(
    raw.infrastructure,
    mode,
    configDir,
    cliOptions,
  );

  const config: ResolvedAppConfig = {
    application,
    docs: resolveDocs(raw.docs, mode, application.name),
    infrastructure,
    data: resolveData(
      raw.data,
      authentication,
      rbac,
      audit,
      infrastructure.database.engine,
    ),
    apis: (raw.apis ? clone(raw.apis) : {}) as ApisConfig,
    customEndpoints: raw.customEndpoints
      ? clone(raw.customEndpoints as Record<string, CustomEndpointConfig>)
      : {},
    authentication,
    integrations: raw.integrations ? clone(raw.integrations) : {},
    apiVariants: raw.apiVariants ? clone(raw.apiVariants) : {},
    rbac,
    audit,
  };

  // Inject storage_objects model when storage is configured
  if (infrastructure.storage) {
    if (INTERNAL_STORAGE_MODEL in config.data.models) {
      throw new ConfigError(
        `Model name "${INTERNAL_STORAGE_MODEL}" is reserved when infrastructure.storage is configured`,
      );
    }
    config.data.models[INTERNAL_STORAGE_MODEL] = buildStorageObjectsModel();
  }

  return config;
}
