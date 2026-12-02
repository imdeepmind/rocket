import {FastifyInstance} from 'fastify';

import {
  buildAuthRouteSchema,
  requireSession,
  sendAuthError,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `GET /auth/me`.
 */
export function registerMeRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.get(
    '/auth/me',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Get the currently authenticated user session',
        requireAuth: true,
        responseDataSchema: {
          type: 'object',
          properties: {
            user: {
              type: 'object',
              additionalProperties: true,
              properties: {
                id: {type: 'string'},
                email: {type: 'string'},
                name: {type: 'string'},
                role: {type: 'string'},
                authType: {type: 'string'},
              },
            },
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const user = await requireSession(request);
        return reply
          .status(200)
          .send(
            app.buildResponse(200, 'Session retrieved successfully', {user}),
          );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
