import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  prepareAuthRoute,
  requireAuthInstance,
  requireSession,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `GET /auth/api-keys`.
 */
export function registerApiKeysListRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'apiKeysList', {
    summary: 'List API keys owned by the authenticated user',
    requireAuth: true,
    responseDataSchema: {
      type: 'object',
      additionalProperties: true,
      properties: {
        apiKeys: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: true,
          },
        },
        total: {type: 'integer'},
        limit: {type: 'integer'},
        offset: {type: 'integer'},
      },
    },
  });
  if (!routeOptions) {
    return;
  }

  app.get('/auth/api-keys', routeOptions, async (request, reply) => {
    try {
      await requireSession(request);
      const auth = requireAuthInstance(app);
      const {headers, response} = await auth.api.listApiKeys({
        query: {},
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply
        .status(200)
        .send(
          app.buildResponse(200, 'API keys retrieved successfully', response),
        );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
