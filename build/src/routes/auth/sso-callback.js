import { prepareAuthRoute, requireAuthInstance, sendAuthError, sendAuthRedirect, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/sso/callback/:id`.
 */
export function registerSsoCallbackRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'ssoCallback', {
        summary: 'Handle OAuth provider callback and issue session cookie',
        params: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'string', minLength: 1 },
            },
        },
        querystring: {
            type: 'object',
            additionalProperties: true,
            properties: {
                code: { type: 'string' },
                error: { type: 'string' },
                error_description: { type: 'string' },
                state: { type: 'string' },
                device_id: { type: 'string' },
                user: { type: 'string' },
                iss: { type: 'string' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.get('/auth/sso/callback/:id', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const res = (await auth.api.callbackOAuth({
                params: { id: request.params.id },
                query: request.query,
                headers: toAuthHeaders(request),
                asResponse: true,
            }));
            if (res.status >= 400) {
                const payload = (await res.json().catch(() => null));
                return sendAuthError(app, reply, Object.assign(new Error(payload?.message || 'OAuth callback failed'), { statusCode: res.status }));
            }
            return sendAuthRedirect(reply, res.headers, '/');
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=sso-callback.js.map