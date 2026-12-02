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
 * Register `DELETE /auth/api-keys/:id`.
 */
export function registerApiKeysDeleteRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.delete<{
    Params: {
      id: string;
    };
  }>(
    '/auth/api-keys/:id',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Delete an API key owned by the authenticated user',
        requireAuth: true,
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: {type: 'string', minLength: 1},
          },
        },
        responseDataSchema: {
          type: 'object',
          properties: {
            success: {type: 'boolean'},
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.deleteApiKey({
          body: {keyId: request.params.id},
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'API key deleted successfully', {
            success: response.success,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
