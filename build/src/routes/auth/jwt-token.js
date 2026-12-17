import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/token`.
 */
export function registerJwtTokenRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'jwtToken', {
        summary: 'Issue a signed JWT for the currently authenticated session',
        requireAuth: true,
        responseDataSchema: {
            type: 'object',
            properties: {
                token: { type: 'string' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.get('/auth/token', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.getToken({
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'JWT issued successfully', {
                token: response.token,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=jwt-token.js.map