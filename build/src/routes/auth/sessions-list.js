import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/sessions`.
 */
export function registerSessionsListRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'sessionsList', {
        summary: 'List all active sessions for the authenticated user',
        requireAuth: true,
        responseDataSchema: {
            type: 'object',
            properties: {
                sessions: {
                    type: 'array',
                    items: {
                        type: 'object',
                        additionalProperties: true,
                    },
                },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.get('/auth/sessions', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.listSessions({
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Sessions retrieved successfully', {
                sessions: response,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=sessions-list.js.map