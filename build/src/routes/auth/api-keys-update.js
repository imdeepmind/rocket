import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `PATCH /auth/api-keys/:id`.
 */
export function registerApiKeysUpdateRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'apiKeysUpdate', {
        summary: 'Update an API key owned by the authenticated user',
        requireAuth: true,
        params: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'string', minLength: 1 },
            },
        },
        body: {
            type: 'object',
            minProperties: 1,
            additionalProperties: false,
            properties: {
                name: { type: 'string', minLength: 1 },
                enabled: { type: 'boolean' },
                expiresIn: { type: 'number', nullable: true },
                metadata: { type: 'object', additionalProperties: true },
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
    app.patch('/auth/api-keys/:id', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.updateApiKey({
                body: {
                    keyId: request.params.id,
                    ...request.body,
                },
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'API key updated successfully', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=api-keys-update.js.map