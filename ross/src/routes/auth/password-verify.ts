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
 * Register `POST /auth/password/verify`.
 */
export function registerPasswordVerifyRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'passwordVerify', {
    summary: 'Verify the authenticated user current password',
    requireAuth: true,
    body: {
      type: 'object',
      required: ['password'],
      additionalProperties: false,
      properties: {
        password: {type: 'string', minLength: 1},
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
      password: string;
    };
  }>('/auth/password/verify', routeOptions, async (request, reply) => {
    try {
      await requireSession(request);
      const auth = requireAuthInstance(app);
      const {headers, response} = await auth.api.verifyPassword({
        body: request.body,
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply.status(200).send(
        app.buildResponse(200, 'Password verified', {
          status: response.status,
        }),
      );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
