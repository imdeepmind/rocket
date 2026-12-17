import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/register`.
 */
export function registerRegisterRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'register', {
        summary: 'Register a new user with email and password',
        body: {
            type: 'object',
            required: ['name', 'email', 'password'],
            additionalProperties: false,
            properties: {
                name: { type: 'string', minLength: 1 },
                email: { type: 'string', format: 'email' },
                password: { type: 'string', minLength: 1 },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                user: authUserResponseSchema,
                token: { type: ['string', 'null'] },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/register', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.signUpEmail({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'User registered successfully', {
                user: response.user,
                token: response.token ?? null,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=register.js.map