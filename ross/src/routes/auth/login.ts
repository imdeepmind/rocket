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
 * Register `POST /auth/login`.
 */
export function registerLoginRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      email: string;
      password: string;
      rememberMe?: boolean;
    };
  }>(
    '/auth/login',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Log in with email and password',
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: {
            email: {type: 'string', format: 'email'},
            password: {type: 'string', minLength: 1},
            rememberMe: {type: 'boolean'},
          },
        },
        responseDataSchema: {
          type: 'object',
          properties: {
            redirect: {type: 'boolean'},
            twoFactorRedirect: {type: 'boolean'},
            token: {type: ['string', 'null']},
            url: {type: 'string'},
            user: authUserResponseSchema,
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.signInEmail({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);

        const raw = response as Record<string, unknown>;
        const data: Record<string, unknown> = {
          ...raw,
          ...(raw.twoFactorRedirect !== undefined
            ? {twoFactorRedirect: Boolean(raw.twoFactorRedirect)}
            : {}),
        };

        return reply
          .status(200)
          .send(app.buildResponse(200, 'Logged in successfully', data));
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
