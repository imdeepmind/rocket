import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  prepareAuthRoute,
  requireAuthInstance,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `GET /auth/jwks`.
 */
export function registerJwtJwksRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'jwtJwks', {
    summary: 'Retrieve public JSON Web Key Set (JWKS) for verifying JWTs',
    responseDataSchema: {
      type: 'object',
      properties: {
        keys: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: true,
          },
        },
      },
    },
  });
  if (!routeOptions) {
    return;
  }

  app.get('/auth/jwks', routeOptions, async (request, reply) => {
    try {
      const auth = requireAuthInstance(app) as unknown as {
        api: {
          getJwks: (opts: {headers: Headers; returnHeaders: true}) => Promise<{
            headers: Headers;
            response: {keys: Record<string, unknown>[]};
          }>;
        };
      };
      const {headers, response} = await auth.api.getJwks({
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply.status(200).send(
        app.buildResponse(200, 'JWKS retrieved successfully', {
          keys: response.keys,
        }),
      );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
