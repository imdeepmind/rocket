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
 * Register `POST /auth/mfa/enable`.
 */
export function registerMfaEnableRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      password: string;
      method?: 'totp' | 'otp';
      issuer?: string;
    };
  }>(
    '/auth/mfa/enable',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Enable two-factor authentication for the authenticated user',
        requireAuth: true,
        body: {
          type: 'object',
          required: ['password'],
          additionalProperties: false,
          properties: {
            password: {type: 'string', minLength: 1},
            method: {type: 'string', enum: ['totp', 'otp']},
            issuer: {type: 'string', minLength: 1},
          },
        },
        responseDataSchema: {
          type: 'object',
          additionalProperties: true,
          properties: {
            totpURI: {type: 'string'},
            backupCodes: {
              type: 'array',
              items: {type: 'string'},
            },
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.enableTwoFactor({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(
            app.buildResponse(
              200,
              'Two-factor authentication enabled',
              response,
            ),
          );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
