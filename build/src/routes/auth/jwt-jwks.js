import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `GET /auth/jwks`.
 */
export function registerJwtJwksRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'jwtJwks', {
        summary: 'Retrieve public JSON Web Key Set (JWKS) for verifying JWTs',
        responseDataSchema: {
            type: 'object',
            properties: {
                keys: {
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
    app.get('/auth/jwks', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.getJwks({
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'JWKS retrieved successfully', {
                keys: response.keys,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=jwt-jwks.js.map