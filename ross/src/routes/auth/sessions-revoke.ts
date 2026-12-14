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
 * Register `POST /auth/sessions/revoke`.
 */
export function registerSessionsRevokeRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'sessionsRevoke', {
    summary: 'Revoke a specific session by token',
    requireAuth: true,
    body: {
      type: 'object',
      required: ['token'],
      additionalProperties: false,
      properties: {
        token: {type: 'string', minLength: 1},
      },
    },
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

  app.post<{
    Body: {
      token: string;
    };
  }>('/auth/sessions/revoke', routeOptions, async (request, reply) => {
    try {
      await requireSession(request);
      const auth = requireAuthInstance(app);
      const {headers, response} = await auth.api.revokeSession({
        body: request.body,
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply.status(200).send(
        app.buildResponse(200, 'Session revoked successfully', {
          status: response.status,
        }),
      );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
