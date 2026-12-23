import {
  AUTH_USER_MODEL,
  INTERNAL_AUTH_MODELS,
} from '@/lib/auth/better-auth/models';
import {AUTH_OPERATION_MAP} from '@/lib/config/auth-operations';
import {buildApiIdentifier, parseApiIdentifier} from '@/lib/config/identifier';
import {deriveApiTags} from '@/lib/config/tags';
import {INTERNAL_STORAGE_MODEL} from '@/lib/storage/models';

import {
  Aggregation,
  QueryOperation,
  ResolvedAppConfig,
  ServerSideParamConfig,
  WebhookConfig,
} from '@/interfaces/config';

/**
 * Fully resolved policy for a single generated API endpoint.
 *
 * Scalar fields (`enabled`, `tags`, `authorization`, `bypassSecret`) inherit
 * from the base (default-variant) API override when the variant does not set
 * them. List fields (`webhooks`, `serverSideParams`, `supported*`) never
 * inherit.
 */
export interface ResolvedApiPolicy {
  enabled: boolean;
  tags: string[];
  authorization: boolean;
  bypassSecret: boolean;
  webhooks: WebhookConfig[];
  serverSideParams: ServerSideParamConfig[];
  supportedQueries: QueryOperation[] | undefined;
  supportedAggregations: Aggregation[] | undefined;
  roles?: Set<string>;
}

export interface ApiRouteTarget {
  identifier: string;
  variant: string;
  policy: ResolvedApiPolicy;
}

/**
 * Resolve the effective policy for one API identifier.
 *
 * Rules:
 *   - internal Better Auth tables (`session`, `account`, `verification`,
 *     `apikey`, `twoFactor`) are always disabled regardless of overrides
 *   - otherwise explicit `enabled` wins; otherwise `disableModelAPIs` on the
 *     model turns `model` / `aggregate` routes off; otherwise on
 *   - `authorization` explicit wins, else the global auth flag
 *   - `bypassSecret` explicit or `false`
 *   - `webhooks` / `serverSideParams` configured or `[]`
 *   - `supportedQueries` / `supportedAggregations` stay `undefined` when absent
 *   - scalar fields inherit base → variant
 */
export function resolveApiPolicy(
  config: ResolvedAppConfig,
  identifier: string,
): ResolvedApiPolicy {
  const parsed = parseApiIdentifier(identifier);
  const defaultVariant = config.application.dangerouslyOverrideDefaultVariant;

  const baseIdentifier = parsed
    ? buildApiIdentifier(
        parsed.module,
        defaultVariant,
        parsed.model,
        parsed.field,
        parsed.operation,
      )
    : identifier;

  const override = config.apis[identifier];
  const baseOverride = config.apis[baseIdentifier];

  const isModelScoped =
    parsed?.module === 'model' ||
    parsed?.module === 'aggregate' ||
    parsed?.module === 'storage';
  const isHardBlockedInternalModel =
    isModelScoped &&
    ((Boolean(config.authentication.enabled) &&
      INTERNAL_AUTH_MODELS.has(parsed.model)) ||
      parsed.model === INTERNAL_STORAGE_MODEL);
  const isModelApiDisabled =
    isModelScoped &&
    Boolean(config.data.models[parsed.model]?.disableModelAPIs);

  const enabled = isHardBlockedInternalModel
    ? false
    : (override?.enabled ?? baseOverride?.enabled ?? !isModelApiDisabled);

  const rawRoles = override?.roles ?? baseOverride?.roles;
  let roles: Set<string> | undefined;

  if (rawRoles && config.rbac?.enabled && config.rbac.roles) {
    roles = new Set(rawRoles);
  }

  const defaultAuthorization =
    parsed?.module === 'auth'
      ? Boolean(
          config.authentication.enabled &&
          AUTH_OPERATION_MAP[parsed.operation]?.requireAuth,
        )
      : config.authentication.enabled;

  return {
    enabled,
    tags: override?.tags ?? baseOverride?.tags ?? deriveApiTags(identifier),
    authorization:
      override?.authorization ??
      baseOverride?.authorization ??
      defaultAuthorization,
    bypassSecret: override?.bypassSecret ?? baseOverride?.bypassSecret ?? false,
    webhooks: override?.webhooks ?? [],
    serverSideParams: override?.serverSideParams ?? [],
    supportedQueries: override?.supportedQueries,
    supportedAggregations: override?.supportedAggregations,
    ...(roles !== undefined ? {roles} : {}),
  };
}

/**
 * Enumerate the default + configured-variant route targets for an API, in
 * registration order. Targets whose policy resolves to disabled are omitted.
 */
export function getApiRouteTargets(
  config: ResolvedAppConfig,
  module: string,
  model: string,
  field: string,
  operation: string,
): ApiRouteTarget[] {
  const defaultVariant = config.application.dangerouslyOverrideDefaultVariant;
  const defaultIdentifier = buildApiIdentifier(
    module,
    defaultVariant,
    model,
    field,
    operation,
  );

  const variants = [
    defaultVariant,
    ...(config.apiVariants[defaultIdentifier]?.variants ?? []),
  ];

  const targets: ApiRouteTarget[] = [];

  for (const variant of new Set(variants)) {
    const identifier = buildApiIdentifier(
      module,
      variant,
      model,
      field,
      operation,
    );
    const policy = resolveApiPolicy(config, identifier);

    if (policy.enabled) {
      targets.push({identifier, variant, policy});
    }
  }

  return targets;
}

/**
 * Resolve the API identifier and effective policy for an auth route operation.
 */
export function resolveAuthRouteTarget(
  config: ResolvedAppConfig,
  operation: string,
): {identifier: string; policy: ResolvedApiPolicy} {
  const defaultVariant = config.application.dangerouslyOverrideDefaultVariant;
  const identifier = buildApiIdentifier(
    'auth',
    defaultVariant,
    AUTH_USER_MODEL,
    'unknown',
    operation,
  );
  const policy = resolveApiPolicy(config, identifier);
  return {identifier, policy};
}
