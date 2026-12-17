import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `DELETE /auth/api-keys/:id`.
 */
export function registerApiKeysDeleteRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'apiKeysDelete', {
        summary: 'Delete an API key owned by the authenticated user',
        requireAuth: true,
        params: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'string', minLength: 1 },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                success: { type: 'boolean' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.delete('/auth/api-keys/:id', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.deleteApiKey({
                body: { keyId: request.params.id },
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'API key deleted successfully', {
                success: response.success,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=api-keys-delete.js.map