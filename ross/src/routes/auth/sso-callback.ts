import {FastifyInstance} from 'fastify';

import {
  buildAuthRouteSchema,
  requireAuthInstance,
  sendAuthError,
  sendAuthRedirect,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `GET /auth/sso/callback/:id`.
 */
export function registerSsoCallbackRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.get<{
    Params: {
      id: string;
    };
    Querystring: {
      code?: string;
      error?: string;
      error_description?: string;
      state?: string;
      device_id?: string;
      user?: string;
      iss?: string;
    };
  }>(
    '/auth/sso/callback/:id',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Handle OAuth provider callback and issue session cookie',
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: {type: 'string', minLength: 1},
          },
        },
        querystring: {
          type: 'object',
          additionalProperties: true,
          properties: {
            code: {type: 'string'},
            error: {type: 'string'},
            error_description: {type: 'string'},
            state: {type: 'string'},
            device_id: {type: 'string'},
            user: {type: 'string'},
            iss: {type: 'string'},
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const auth = requireAuthInstance(app);
        const res = (await auth.api.callbackOAuth({
          params: {id: request.params.id},
          query: request.query,
          headers: toAuthHeaders(request),
          asResponse: true,
        })) as unknown as Response;

        if (res.status >= 400) {
          const payload = (await res.json().catch(() => null)) as {
            message?: string;
          } | null;
          return sendAuthError(
            app,
            reply,
            Object.assign(
              new Error(payload?.message || 'OAuth callback failed'),
              {statusCode: res.status},
            ),
          );
        }

        return sendAuthRedirect(reply, res.headers, '/');
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
