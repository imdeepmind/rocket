import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  buildAuthRouteSchema,
  requireAuthInstance,
  requireSession,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `POST /auth/api-keys`.
 */
export function registerApiKeysCreateRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      name?: string;
      expiresIn?: number | null;
      prefix?: string;
      metadata?: Record<string, unknown>;
      permissions?: Record<string, string[]>;
    };
  }>(
    '/auth/api-keys',
    {
      preValidation: async request => {
        if (request.body === undefined) {
          request.body = {};
        }
      },
      schema: buildAuthRouteSchema(config, {
        summary: 'Create a new API key for the authenticated user',
        requireAuth: true,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: {type: 'string', minLength: 1},
            expiresIn: {type: ['number', 'null']},
            prefix: {type: 'string', minLength: 1},
            metadata: {type: 'object', additionalProperties: true},
            permissions: {
              type: 'object',
              additionalProperties: {
                type: 'array',
                items: {type: 'string'},
              },
            },
          },
        },
        responseDataSchema: {
          type: 'object',
          additionalProperties: true,
          properties: {
            id: {type: 'string'},
            key: {type: 'string'},
            name: {type: ['string', 'null']},
            prefix: {type: ['string', 'null']},
            start: {type: ['string', 'null']},
            enabled: {type: 'boolean'},
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.createApiKey({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(
            app.buildResponse(200, 'API key created successfully', response),
          );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
