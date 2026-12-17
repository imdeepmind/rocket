import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/accounts/unlink`.
 */
export function registerAccountsUnlinkRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'accountsUnlink', {
        summary: 'Unlink an account from the authenticated user',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['accountId'],
            additionalProperties: false,
            properties: {
                accountId: { type: 'string', minLength: 1 },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                status: { type: 'boolean' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/accounts/unlink', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.unlinkAccount({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Account unlinked successfully', {
                status: response.status,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=accounts-unlink.js.map