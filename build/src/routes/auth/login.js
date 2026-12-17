import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/login`.
 */
export function registerLoginRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'login', {
        summary: 'Log in with email and password',
        body: {
            type: 'object',
            required: ['email', 'password'],
            additionalProperties: false,
            properties: {
                email: { type: 'string', format: 'email' },
                password: { type: 'string', minLength: 1 },
                rememberMe: { type: 'boolean' },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                redirect: { type: 'boolean' },
                twoFactorRedirect: { type: 'boolean' },
                token: { type: ['string', 'null'] },
                url: { type: 'string' },
                user: authUserResponseSchema,
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/login', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.signInEmail({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            const raw = response;
            const data = {
                ...raw,
                ...(raw.twoFactorRedirect !== undefined
                    ? { twoFactorRedirect: Boolean(raw.twoFactorRedirect) }
                    : {}),
            };
            return reply
                .status(200)
                .send(app.buildResponse(200, 'Logged in successfully', data));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=login.js.map