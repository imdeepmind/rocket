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
 * Register `POST /auth/mfa/backup-codes/verify`.
 */
export function registerMfaBackupCodesVerifyRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      code: string;
      disableSession?: boolean;
      trustDevice?: boolean;
    };
  }>(
    '/auth/mfa/backup-codes/verify',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Verify a single-use two-factor backup code',
        body: {
          type: 'object',
          required: ['code'],
          additionalProperties: false,
          properties: {
            code: {type: 'string', minLength: 1},
            disableSession: {type: 'boolean'},
            trustDevice: {type: 'boolean'},
          },
        },
        responseDataSchema: {
          type: 'object',
          additionalProperties: true,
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
        const {headers, response} = await auth.api.verifyBackupCode({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(app.buildResponse(200, 'Backup code verified', response));
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
