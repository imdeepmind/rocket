import {FastifyInstance} from 'fastify';

import {
  applyAuthHeaders,
  prepareAuthRoute,
  requireAuthInstance,
  sendAuthError,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register `GET /auth/token`.
 */
export function registerJwtTokenRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  const routeOptions = prepareAuthRoute(app, config, 'jwtToken', {
    summary: 'Issue a signed JWT for the currently authenticated session',
    requireAuth: true,
    responseDataSchema: {
      type: 'object',
      properties: {
        token: {type: 'string'},
      },
    },
  });
  if (!routeOptions) {
    return;
  }

  app.get('/auth/token', routeOptions, async (request, reply) => {
    try {
      const auth = requireAuthInstance(app) as unknown as {
        api: {
          getToken: (opts: {
            headers: Headers;
            returnHeaders: true;
          }) => Promise<{headers: Headers; response: {token: string}}>;
        };
      };
      const {headers, response} = await auth.api.getToken({
        headers: toAuthHeaders(request),
        returnHeaders: true,
      });
      applyAuthHeaders(reply, headers);
      return reply.status(200).send(
        app.buildResponse(200, 'JWT issued successfully', {
          token: response.token,
        }),
      );
    } catch (err) {
      return sendAuthError(app, reply, err);
    }
  });
}
