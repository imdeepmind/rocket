import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/api-keys/:id`.
 */
export function registerApiKeysGetRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'apiKeysGet', {
        summary: 'Get metadata for a single API key by ID',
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
            additionalProperties: true,
        },
    });
    if (!routeOptions) {
        return;
    }
    app.get('/auth/api-keys/:id', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.getApiKey({
                query: { id: request.params.id },
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'API key retrieved successfully', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=api-keys-get.js.map