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
 * Register `POST /auth/sessions/revoke-all`.
 */
export function registerSessionsRevokeAllRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'sessionsRevokeAll', {
    summary: 'Revoke all sessions for the authenticated user',
    requireAuth: true,
    responseDataSchema: {
      type: 'object',
      properties: {
        status: {type: 'boolean'},
      },
    },
  });
  if (!routeOptions) {
    return;
  }

  app.post(
    '/auth/sessions/revoke-all',
    routeOptions,
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.revokeSessions({
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'All sessions revoked successfully', {
            status: response.status,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
