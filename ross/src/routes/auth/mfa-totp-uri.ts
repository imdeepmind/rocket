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
 * Register `POST /auth/mfa/totp/uri`.
 */
export function registerMfaTotpUriRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      password: string;
    };
  }>(
    '/auth/mfa/totp/uri',
    {
      schema: buildAuthRouteSchema(config, {
        summary:
          'Retrieve the TOTP provisioning URI for the authenticated user',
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
            totpURI: {type: 'string'},
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.getTOTPURI({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'TOTP URI retrieved', {
            totpURI: response.totpURI,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
