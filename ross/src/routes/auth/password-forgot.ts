import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  buildAuthRouteSchema,
  requireAuthInstance,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `POST /auth/password/forgot`.
 */
export function registerPasswordForgotRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      email: string;
    };
  }>(
    '/auth/password/forgot',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Request a password reset OTP via email',
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: {
            email: {type: 'string', format: 'email'},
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
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.requestPasswordResetEmailOTP(
          {
            body: request.body,
            headers: toAuthHeaders(request),
            returnHeaders: true,
          },
        );
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Password reset OTP sent', {
            success: response.success,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
