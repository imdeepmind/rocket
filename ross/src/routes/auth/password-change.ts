import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  authUserResponseSchema,
  buildAuthRouteSchema,
  requireAuthInstance,
  requireSession,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `POST /auth/password/change`.
 */
export function registerPasswordChangeRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      currentPassword: string;
      newPassword: string;
      revokeOtherSessions?: boolean;
    };
  }>(
    '/auth/password/change',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Change the authenticated user password',
        requireAuth: true,
        body: {
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          additionalProperties: false,
          properties: {
            currentPassword: {type: 'string', minLength: 1},
            newPassword: {type: 'string', minLength: 1},
            revokeOtherSessions: {type: 'boolean'},
          },
        },
        responseDataSchema: {
          type: 'object',
          properties: {
            token: {type: ['string', 'null']},
            user: authUserResponseSchema,
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.changePassword({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Password changed successfully', {
            token: response.token ?? null,
            user: response.user,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
