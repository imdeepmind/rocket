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
 * Register `PATCH /auth/api-keys/:id`.
 */
export function registerApiKeysUpdateRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.patch<{
    Params: {
      id: string;
    };
    Body: {
      name?: string;
      enabled?: boolean;
      expiresIn?: number | null;
      metadata?: Record<string, unknown>;
      permissions?: Record<string, string[]> | null;
    };
  }>(
    '/auth/api-keys/:id',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Update an API key owned by the authenticated user',
        requireAuth: true,
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: {type: 'string', minLength: 1},
          },
        },
        body: {
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: {
            name: {type: 'string', minLength: 1},
            enabled: {type: 'boolean'},
            expiresIn: {type: ['number', 'null']},
            metadata: {type: 'object', additionalProperties: true},
            permissions: {
              type: ['object', 'null'],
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
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.updateApiKey({
          body: {
            keyId: request.params.id,
            ...request.body,
          },
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(
            app.buildResponse(200, 'API key updated successfully', response),
          );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
