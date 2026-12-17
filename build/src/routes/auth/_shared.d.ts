import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { RossAuth } from '../../lib/auth/better-auth/index.js';
import { resolveAuthRouteTarget, ResolvedApiPolicy } from '../../lib/config/api.js';
import { ResolvedAppConfig } from '../../interfaces/config.js';
import { AuthenticatedUser } from '../../types/fastify.js';
export { resolveAuthRouteTarget };
export declare const AUTH_OPENAPI_TAG = "Authentication";
export declare const authUserResponseSchema: {
    type: string;
    additionalProperties: boolean;
    properties: {
        id: {
            type: string;
        };
        email: {
            type: string;
        };
        name: {
            type: string;
        };
        emailVerified: {
            type: string;
        };
        image: {
            type: string[];
        };
    };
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
export declare function buildAuthPreValidation(app: FastifyInstance, config: ResolvedAppConfig, policy: ResolvedApiPolicy, afterAuth?: (request: FastifyRequest, reply: FastifyReply) => Promise<void>, operation?: string): ((request: FastifyRequest, reply: FastifyReply) => Promise<void | undefined>) | undefined;
/**
 * Convert Fastify request headers into a Web `Headers` instance for Better Auth.
 */
export declare function toAuthHeaders(request: FastifyRequest): Headers;
/**
 * Copy auth-relevant response headers (`set-cookie`, `set-auth-token`,
 * `location`) from a Better Auth `Headers` object onto a Fastify reply.
 */
export declare function applyAuthHeaders(reply: FastifyReply, headers: Headers): void;
/**
 * Return the initialized Better Auth instance or throw a `500` error if
 * authentication is not enabled on `app`.
 */
export declare function requireAuthInstance(app: FastifyInstance): RossAuth;
/**
 * Authenticate the current request via `request.authenticate()` and return the
 * resolved `AuthenticatedUser`. Throws `401` if authentication does not
 * populate `request.user`.
 */
export declare function requireSession(request: FastifyRequest): Promise<AuthenticatedUser>;
/**
 * Map a Better Auth `APIError` or generic error into an HTTP status code and
 * message suitable for `fastify.buildResponse`.
 */
export declare function mapAuthError(err: unknown): {
    statusCode: number;
    message: string;
};
/**
 * Send a Better Auth error using the standard ROSS `{ code, message, data }`
 * response envelope.
 */
export declare function sendAuthError(app: FastifyInstance, reply: FastifyReply, err: unknown): FastifyReply;
/**
 * Apply auth response headers (including `set-cookie`) and issue a `302`
 * redirect to `headers.get('location')` or `fallbackLocation`.
 */
export declare function sendAuthRedirect(reply: FastifyReply, headers: Headers, fallbackLocation?: string): FastifyReply;
/**
 * Build the Fastify/OpenAPI schema for an auth route following ROSS's
 * response envelope and security scheme conventions.
 */
export declare function buildAuthRouteSchema(config: ResolvedAppConfig, options: AuthRouteSchemaOptions): Record<string, unknown>;
/**
 * Prepare Fastify route options (`config.apiIdentifier`, `preValidation`,
 * `schema`) for an auth route operation, returning `undefined` when disabled
 * via `config.apis`.
 */
export declare function prepareAuthRoute(app: FastifyInstance, config: ResolvedAppConfig, operation: string, schemaOptions: AuthRouteSchemaOptions, afterAuth?: (request: FastifyRequest, reply: FastifyReply) => Promise<void>): {
    config: {
        apiIdentifier: string;
    };
    schema: Record<string, unknown>;
    preValidation?: (request: FastifyRequest, reply: FastifyReply) => Promise<void | undefined>;
} | undefined;
