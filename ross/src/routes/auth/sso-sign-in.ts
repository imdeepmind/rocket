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
 * Register `POST /auth/sso/:provider`.
 */
export function registerSsoSignInRoute(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  app.post<{
    Params: {
      provider: string;
    };
    Body: {
      callbackURL?: string;
      newUserCallbackURL?: string;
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
        expiresAt?: number;
        user?: {
          name?: {
            firstName?: string;
            lastName?: string;
          };
          email?: string;
        };
      };
      additionalParams?: Record<string, string>;
    };
  }>(
    '/auth/sso/:provider',
    {
      preValidation: async request => {
        if (request.body === undefined) {
          request.body = {};
        }
      },
      schema: buildAuthRouteSchema(config, {
        summary: 'Initiate social sign-in with an OAuth provider',
        params: {
          type: 'object',
          required: ['provider'],
          properties: {
            provider: {type: 'string', minLength: 1},
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            callbackURL: {type: 'string'},
            newUserCallbackURL: {type: 'string'},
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
            redirect: {type: 'boolean'},
            url: {type: 'string'},
            token: {type: 'string'},
            user: authUserResponseSchema,
          },
        },
      }),
    },
    async (request, reply) => {
      try {
        const auth = requireAuthInstance(app);
        const {headers, response} = await auth.api.signInSocial({
          body: {
            ...request.body,
            provider: request.params.provider,
          },
          headers: toAuthHeaders(request),
          returnHeaders: true,
        });
        applyAuthHeaders(reply, headers);
        return reply
          .status(200)
          .send(app.buildResponse(200, 'Social sign-in initiated', response));
      } catch (err) {
        return sendAuthError(app, reply, err);
      }
    },
  );
}
