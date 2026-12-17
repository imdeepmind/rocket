import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/sso/:provider`.
 */
export function registerSsoSignInRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'ssoSignIn', {
        summary: 'Initiate social sign-in with an OAuth provider',
        params: {
            type: 'object',
            required: ['provider'],
            properties: {
                provider: { type: 'string', minLength: 1 },
            },
        },
        body: {
            type: 'object',
            additionalProperties: false,
            properties: {
                callbackURL: { type: 'string' },
                newUserCallbackURL: { type: 'string' },
                errorCallbackURL: { type: 'string' },
                disableRedirect: { type: 'boolean' },
                scopes: { type: 'array', items: { type: 'string' } },
                requestSignUp: { type: 'boolean' },
                loginHint: { type: 'string' },
                idToken: { type: 'object', additionalProperties: true },
                additionalParams: {
                    type: 'object',
                    additionalProperties: { type: 'string' },
                },
            },
        },
        responseDataSchema: {
            type: 'object',
            additionalProperties: true,
            properties: {
                redirect: { type: 'boolean' },
                url: { type: 'string' },
                token: { type: 'string' },
                user: authUserResponseSchema,
            },
        },
    }, async (request) => {
        if (request.body === undefined) {
            request.body = {};
        }
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/sso/:provider', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.signInSocial({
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
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=sso-sign-in.js.map