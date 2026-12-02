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
 * Register `POST /auth/mfa/otp/verify`.
 */
export function registerMfaOtpVerifyRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      code: string;
      trustDevice?: boolean;
    };
  }>(
    '/auth/mfa/otp/verify',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Verify a two-factor authentication email OTP code',
        body: {
          type: 'object',
          required: ['code'],
          additionalProperties: false,
          properties: {
            code: {type: 'string', minLength: 1},
            trustDevice: {type: 'boolean'},
          },
        },
        responseDataSchema: {
          type: 'object',
          properties: {
            token: {type: 'string'},
            user: authUserResponseSchema,
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.verifyTwoFactorOTP({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(app.buildResponse(200, 'Two-factor OTP verified', response));
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
