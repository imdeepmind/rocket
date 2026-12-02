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
 * Register `POST /auth/mfa/backup-codes/generate`.
 */
export function registerMfaBackupCodesGenerateRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      password: string;
    };
  }>(
    '/auth/mfa/backup-codes/generate',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Generate a new set of two-factor backup codes',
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
        const {headers, response} = await auth.api.generateBackupCodes({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Backup codes generated', {
            status: response.status,
            backupCodes: response.backupCodes,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
