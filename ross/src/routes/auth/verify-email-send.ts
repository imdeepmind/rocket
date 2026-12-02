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
 * Register `POST /auth/verify-email/send`.
 */
export function registerVerifyEmailSendRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      email: string;
    };
  }>(
    '/auth/verify-email/send',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Send an email verification OTP code',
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
        const {headers, response} = await auth.api.sendVerificationOTP({
          body: {
            email: request.body.email,
            type: 'email-verification',
          },
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Verification OTP sent', {
            success: response.success,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
