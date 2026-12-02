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
 * Register `POST /auth/password/reset`.
 */
export function registerPasswordResetRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      email: string;
      otp: string;
      password: string;
    };
  }>(
    '/auth/password/reset',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Reset a password using an email OTP code',
        body: {
          type: 'object',
          required: ['email', 'otp', 'password'],
          additionalProperties: false,
          properties: {
            email: {type: 'string', format: 'email'},
            otp: {type: 'string', minLength: 1},
            password: {type: 'string', minLength: 1},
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
        const {headers, response} = await auth.api.resetPasswordEmailOTP({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Password reset successfully', {
            success: response.success,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
