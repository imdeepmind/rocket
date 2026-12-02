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
 * Register `POST /auth/accounts/link`.
 */
export function registerAccountsLinkRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Body: {
      provider: string;
      callbackURL?: string;
      errorCallbackURL?: string;
      disableRedirect?: boolean;
      scopes?: string[];
      requestSignUp?: boolean;
      loginHint?: string;
      idToken?: {
        token: string;
        nonce?: string;
        accessToken?: string;
        refreshToken?: string;
      };
      additionalParams?: Record<string, string>;
    };
  }>(
    '/auth/accounts/link',
    {
      schema: buildAuthRouteSchema(config, {
        summary: 'Link a social provider account to the authenticated user',
        requireAuth: true,
        body: {
          type: 'object',
          required: ['provider'],
          additionalProperties: false,
          properties: {
            provider: {type: 'string', minLength: 1},
            callbackURL: {type: 'string'},
            errorCallbackURL: {type: 'string'},
            disableRedirect: {type: 'boolean'},
            scopes: {type: 'array', items: {type: 'string'}},
            requestSignUp: {type: 'boolean'},
            loginHint: {type: 'string'},
            idToken: {type: 'object', additionalProperties: true},
            additionalParams: {
              type: 'object',
              additionalProperties: {type: 'string'},
            },
          },
        },
        responseDataSchema: {
          type: 'object',
          additionalProperties: true,
          properties: {
            url: {type: 'string'},
            redirect: {type: 'boolean'},
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        await requireSession(request);
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.linkSocialAccount({
          body: request.body,
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(app.buildResponse(200, 'Account linking initiated', response));
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
