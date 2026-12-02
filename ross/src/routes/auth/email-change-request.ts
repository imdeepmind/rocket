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
 * Register `POST /auth/email/change/request`.
 */
export function registerEmailChangeRequestRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      newEmail: string;
      otp?: string;
    };
  }>(
    '/auth/email/change/request',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Request an OTP code to change the authenticated user email',
        requireAuth: true,
        body: {
          type: 'object',
          required: ['newEmail'],
          additionalProperties: false,
          properties: {
            newEmail: {type: 'string', format: 'email'},
            otp: {type: 'string', minLength: 1},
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
        const {headers, response} = await auth.api.requestEmailChangeEmailOTP({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Email change OTP sent', {
            success: response.success,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
