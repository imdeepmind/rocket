import { prepareAuthRoute, requireSession, sendAuthError, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/me`.
 */
export function registerMeRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'me', {
        summary: 'Get the currently authenticated user session',
        requireAuth: true,
        responseDataSchema: {
            type: 'object',
            properties: {
                user: {
                    type: 'object',
                    additionalProperties: true,
                    properties: {
                        id: { type: 'string' },
                        email: { type: 'string' },
                        name: { type: 'string' },
                        role: { type: 'string' },
                        authType: { type: 'string' },
                    },
                },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.get('/auth/me', routeOptions, async (request, reply) => {
        try {
            const user = await requireSession(request);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'Session retrieved successfully', { user }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=me.js.map