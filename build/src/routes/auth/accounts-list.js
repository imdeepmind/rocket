import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/accounts`.
 */
export function registerAccountsListRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'accountsList', {
        summary: 'List linked accounts for the authenticated user',
        requireAuth: true,
        responseDataSchema: {
            type: 'object',
            properties: {
                accounts: {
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
    app.get('/auth/accounts', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.listUserAccounts({
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Linked accounts retrieved successfully', {
                accounts: response,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=accounts-list.js.map