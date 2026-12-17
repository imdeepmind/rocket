import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/api-keys`.
 */
export function registerApiKeysCreateRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'apiKeysCreate', {
        summary: 'Create a new API key for the authenticated user',
        requireAuth: true,
        body: {
            type: 'object',
            additionalProperties: false,
            properties: {
                name: { type: 'string', minLength: 1 },
                expiresIn: { type: 'number', nullable: true },
                prefix: { type: 'string', minLength: 1 },
                metadata: { type: 'object', additionalProperties: true },
            },
        },
        responseDataSchema: {
            type: 'object',
            additionalProperties: true,
            properties: {
                id: { type: 'string' },
                key: { type: 'string' },
                name: { type: ['string', 'null'] },
                prefix: { type: ['string', 'null'] },
                start: { type: ['string', 'null'] },
                enabled: { type: 'boolean' },
            },
        },
    }, async (request) => {
        if (request.body === undefined) {
            request.body = {};
        }
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/api-keys', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.createApiKey({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'API key created successfully', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=api-keys-create.js.map