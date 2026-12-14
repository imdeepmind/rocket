import {APIError} from 'better-auth/api';
import {fromNodeHeaders} from 'better-auth/node';
import {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';

import {RossAuth} from '@/lib/auth/better-auth';
import {resolveAuthRouteTarget, ResolvedApiPolicy} from '@/lib/config/api';
import {
  buildSecurityArray,
  getResponseStructureSchema,
} from '@/lib/schema/response';
import {buildPreValidation} from '@/lib/server/prevalidation';

import {ResolvedAppConfig} from '@/interfaces/config';
import {AuthenticatedUser} from '@/types/fastify';

import {parseDuration} from '@/utils/duration';

export {resolveAuthRouteTarget};

export const AUTH_OPENAPI_TAG = 'Authentication';

export const authUserResponseSchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    id: {type: 'string'},
    email: {type: 'string'},
    name: {type: 'string'},
    emailVerified: {type: 'boolean'},
    image: {type: ['string', 'null']},
  },
};

export interface AuthRouteSchemaOptions {
  summary: string;
  description?: string;
  tags?: string[];
  body?: Record<string, unknown>;
  querystring?: Record<string, unknown>;
  params?: Record<string, unknown>;
  responseDataSchema?: Record<string, unknown>;
  statusCodes?: number[];
  requireAuth?: boolean;
  hasRoles?: boolean;
}

/**
 * Build a Fastify `preValidation` hook for an auth route enforcing
 * `policy.authorization` and `policy.roles` (when configured), optionally
 * followed by a route-specific hook (e.g. defaulting an omitted body to `{}`).
 */
export function buildAuthPreValidation(
  app: FastifyInstance,
  config: ResolvedAppConfig,
  policy: ResolvedApiPolicy,
  afterAuth?: (request: FastifyRequest, reply: FastifyReply) => Promise<void>,
  operation?: string,
):
  | ((
      request: FastifyRequest,
      reply: FastifyReply,
    ) => Promise<void | undefined>)
  | undefined {
  const rateLimitConfig = config.authentication.enabled
    ? config.authentication.rateLimit
    : undefined;
  const enforceRateLimit = Boolean(rateLimitConfig?.enabled && app.cache);
  const authCheck = policy.authorization
    ? buildPreValidation(app, config, policy.authorization, policy.roles)
    : undefined;

  if (!enforceRateLimit && !authCheck && !afterAuth) {
    return undefined;
  }

  return async (request, reply) => {
    if (enforceRateLimit) {
      const windowSeconds = rateLimitConfig?.window
        ? Math.floor(parseDuration(rateLimitConfig.window) / 1000)
        : 10;
      const max = rateLimitConfig?.max ?? 100;
      const count = await app.cache.increment(
        `auth-rl:${request.ip}:${operation ?? request.url}`,
        windowSeconds,
      );
      if (count > max) {
        reply.header('retry-after', windowSeconds);
        await reply
          .status(429)
          .send(
            app.buildResponse(
              429,
              'Too many requests. Please try again later.',
              null,
            ),
          );
        return;
      }
    }
    if (authCheck) {
      await authCheck(request, reply);
      if (reply.sent) {
        return;
      }
    }
    if (afterAuth) {
      await afterAuth(request, reply);
    }
  };
}

/**
 * Convert Fastify request headers into a Web `Headers` instance for Better Auth.
 */
export function toAuthHeaders(request: FastifyRequest): Headers {
  return fromNodeHeaders(request.headers);
}

/**
 * Copy auth-relevant response headers (`set-cookie`, `set-auth-token`,
 * `location`) from a Better Auth `Headers` object onto a Fastify reply.
 */
export function applyAuthHeaders(reply: FastifyReply, headers: Headers): void {
  const cookies =
    typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];

  if (cookies.length > 0) {
    reply.header('set-cookie', cookies);
  } else {
    const singleCookie = headers.get('set-cookie');
    if (singleCookie) {
      reply.header('set-cookie', singleCookie);
    }
  }

  const authToken = headers.get('set-auth-token');
  if (authToken) {
    reply.header('set-auth-token', authToken);
  }

  const location = headers.get('location');
  if (location) {
    reply.header('location', location);
  }
}

/**
 * Return the initialized Better Auth instance or throw a `500` error if
 * authentication is not enabled on `app`.
 */
export function requireAuthInstance(app: FastifyInstance): RossAuth {
  if (!app.auth) {
    throw Object.assign(new Error('Authentication is not enabled'), {
      statusCode: 500,
    });
  }
  return app.auth;
}

/**
 * Authenticate the current request via `request.authenticate()` and return the
 * resolved `AuthenticatedUser`. Throws `401` if authentication does not
 * populate `request.user`.
 */
export async function requireSession(
  request: FastifyRequest,
): Promise<AuthenticatedUser> {
  await request.authenticate();
  if (!request.user) {
    throw Object.assign(new Error('Invalid or expired authentication token'), {
      statusCode: 401,
    });
  }
  return request.user;
}

/**
 * Map a Better Auth `APIError` or generic error into an HTTP status code and
 * message suitable for `fastify.buildResponse`.
 */
export function mapAuthError(err: unknown): {
  statusCode: number;
  message: string;
} {
  if (err instanceof APIError) {
    const statusCode =
      err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    const bodyMessage =
      typeof (err.body as {message?: unknown} | undefined)?.message === 'string'
        ? (err.body as {message: string}).message
        : undefined;
    return {
      statusCode,
      message: bodyMessage || err.message || 'Authentication failed',
    };
  }

  if (err instanceof Error) {
    const rawStatus = (err as Error & {statusCode?: unknown}).statusCode;
    const statusCode =
      typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 600
        ? rawStatus
        : 500;
    return {
      statusCode,
      message: err.message || 'Authentication failed',
    };
  }

  return {
    statusCode: 500,
    message: 'Authentication failed',
  };
}

/**
 * Send a Better Auth error using the standard ROSS `{ code, message, data }`
 * response envelope.
 */
export function sendAuthError(
  app: FastifyInstance,
  reply: FastifyReply,
  err: unknown,
): FastifyReply {
  const {statusCode, message} = mapAuthError(err);
  return reply
    .status(statusCode)
    .send(app.buildResponse(statusCode, message, null));
}

/**
 * Apply auth response headers (including `set-cookie`) and issue a `302`
 * redirect to `headers.get('location')` or `fallbackLocation`.
 */
export function sendAuthRedirect(
  reply: FastifyReply,
  headers: Headers,
  fallbackLocation = '/',
): FastifyReply {
  applyAuthHeaders(reply, headers);
  const target = headers.get('location') || fallbackLocation;
  return reply.status(302).header('location', target).send();
}

const errorEnvelopeSchema = {
  type: 'object',
  properties: {
    code: {type: 'integer'},
    message: {type: 'string'},
    data: {type: 'null'},
  },
};

/**
 * Build the Fastify/OpenAPI schema for an auth route following ROSS's
 * response envelope and security scheme conventions.
 */
export function buildAuthRouteSchema(
  config: ResolvedAppConfig,
  options: AuthRouteSchemaOptions,
): Record<string, unknown> {
  const statusCodes = options.statusCodes ?? [200];
  const responseDataSchema = options.responseDataSchema ?? {
    type: 'object',
    additionalProperties: true,
  };

  const response: Record<number, object> = {
    ...getResponseStructureSchema(statusCodes, responseDataSchema),
    400: errorEnvelopeSchema,
    500: errorEnvelopeSchema,
  };

  if (options.requireAuth) {
    response[401] = errorEnvelopeSchema;
  }

  if (options.hasRoles) {
    response[403] = errorEnvelopeSchema;
  }

  const schema: Record<string, unknown> = {
    tags: options.tags ?? [AUTH_OPENAPI_TAG],
    summary: options.summary,
    security: buildSecurityArray(config, options.requireAuth ?? false),
    response,
  };

  if (options.description) {
    schema.description = options.description;
  }
  if (options.body) {
    schema.body = options.body;
  }
  if (options.querystring) {
    schema.querystring = options.querystring;
  }
  if (options.params) {
    schema.params = options.params;
  }

  return schema;
}

/**
 * Prepare Fastify route options (`config.apiIdentifier`, `preValidation`,
 * `schema`) for an auth route operation, returning `undefined` when disabled
 * via `config.apis`.
 */
export function prepareAuthRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
  operation: string,
  schemaOptions: AuthRouteSchemaOptions,
  afterAuth?: (request: FastifyRequest, reply: FastifyReply) => Promise<void>,
):
  | {
      config: {apiIdentifier: string};
      schema: Record<string, unknown>;
      preValidation?: (
        request: FastifyRequest,
        reply: FastifyReply,
      ) => Promise<void | undefined>;
    }
  | undefined {
  const {identifier: apiIdentifier, policy} = resolveAuthRouteTarget(
    config,
    operation,
  );
  if (!policy.enabled) {
    return undefined;
  }

  const preValidation = buildAuthPreValidation(
    app,
    config,
    policy,
    afterAuth,
    operation,
  );
  const schema = buildAuthRouteSchema(config, {
    ...schemaOptions,
    requireAuth: policy.authorization,
    tags: config.apis[apiIdentifier]?.tags ?? schemaOptions.tags,
    hasRoles: Boolean(policy.roles?.size),
  });

  return {
    config: {apiIdentifier},
    ...(preValidation ? {preValidation} : {}),
    schema,
  };
}
