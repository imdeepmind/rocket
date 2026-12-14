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
 * Register `DELETE /auth/me`.
 */
export function registerMeDeleteRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(
    app,
    config,
    'meDelete',
    {
      summary: 'Delete the authenticated user account',
      requireAuth: true,
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          password: {type: 'string', minLength: 1},
        },
      },
      responseDataSchema: {
        type: 'object',
        properties: {
          success: {type: 'boolean'},
          message: {type: 'string'},
        },
      },
    },
    async request => {
      if (request.body === undefined) {
        request.body = {};
      }
    },
  );
  if (!routeOptions) {
    return;
  }

  app.delete<{
    Body: {
      password?: string;
    };
  }>('/auth/me', routeOptions, async (request, reply) => {
    try {
      await requireSession(request);
      const auth = requireAuthInstance(app);
      const {headers, response} = await auth.api.deleteUser({
        body: request.body,
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply.status(200).send(
        app.buildResponse(200, 'Account deleted successfully', {
          success: response.success,
          message: response.message,
        }),
      );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
