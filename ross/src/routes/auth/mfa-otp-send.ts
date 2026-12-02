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
 * Register `POST /auth/mfa/otp/send`.
 */
export function registerMfaOtpSendRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body?: {
      trustDevice?: boolean;
    };
  }>(
    '/auth/mfa/otp/send',
    {
      preValidation: async request => {
        if (request.body === undefined) {
          request.body = {};
        }
      },
      schema: buildAuthRouteSchema(config, {
        summary: 'Send a two-factor authentication OTP via email',
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            trustDevice: {type: 'boolean'},
          },
        },
        responseDataSchema: {
          type: 'object',
          properties: {
            status: {type: 'boolean'},
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.sendTwoFactorOTP({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Two-factor OTP sent', {
            status: response.status,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
