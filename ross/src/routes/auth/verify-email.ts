import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  authUserResponseSchema,
  buildAuthRouteSchema,
  requireAuthInstance,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `POST /auth/verify-email`.
 */
export function registerVerifyEmailRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      email: string;
      otp: string;
    };
  }>(
    '/auth/verify-email',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Verify an email address using an OTP code',
        body: {
          type: 'object',
          required: ['email', 'otp'],
          additionalProperties: false,
          properties: {
            email: {type: 'string', format: 'email'},
            otp: {type: 'string', minLength: 1},
          },
        },
        responseDataSchema: {
          type: 'object',
          properties: {
            status: {type: 'boolean'},
            token: {type: ['string', 'null']},
            user: authUserResponseSchema,
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.verifyEmailOTP({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Email verified successfully', {
            status: response.status,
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
