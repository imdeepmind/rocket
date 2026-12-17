import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/accounts/link`.
 */
export function registerAccountsLinkRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'accountsLink', {
        summary: 'Link a social provider account to the authenticated user',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['provider'],
            additionalProperties: false,
            properties: {
                provider: { type: 'string', minLength: 1 },
                callbackURL: { type: 'string' },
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
                url: { type: 'string' },
                redirect: { type: 'boolean' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/accounts/link', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.linkSocialAccount({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'Account linking initiated', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=accounts-link.js.map