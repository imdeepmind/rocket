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
 * Register `POST /auth/logout`.
 */
export function registerLogoutRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'logout', {
    summary: 'Log out and revoke the current session',
    requireAuth: true,
    responseDataSchema: {
      type: 'object',
      properties: {
        success: {type: 'boolean'},
      },
    },
  });
  if (!routeOptions) {
    return;
  }

  app.post('/auth/logout', routeOptions, async (request, reply) => {
    try {
      await requireSession(request);
      const auth = requireAuthInstance(app);
      const {headers, response} = await auth.api.signOut({
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply.status(200).send(
        app.buildResponse(200, 'Logged out successfully', {
          success: Boolean(response.success),
        }),
      );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
