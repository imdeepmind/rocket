import {FastifyInstance} from 'fastify';

import {getProtectedUserWriteFields} from '@/lib/auth/better-auth/models';
import {buildProtectedFieldsPreValidation} from '@/lib/schema/body';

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
 * Register `PATCH /auth/me`.
 */
export function registerMeUpdateRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const protectedFields = getProtectedUserWriteFields(config);

  app.patch<{
    Body: {
      name?: string;
      image?: string | null;
    };
  }>(
    '/auth/me',
    {
      preValidation: buildProtectedFieldsPreValidation(app, protectedFields),
      schema: buildAuthRouteSchema(config, {
        summary: 'Update the authenticated user profile',
        requireAuth: true,
        body: {
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: {
            name: {type: 'string', minLength: 1},
            image: {type: ['string', 'null']},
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
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.updateUser({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply.status(200).send(
          app.buildResponse(200, 'Profile updated successfully', {
            status: response.status,
          }),
        );
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
