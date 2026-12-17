import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/verify-email`.
 */
export function registerVerifyEmailRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'verifyEmail', {
        summary: 'Verify an email address using an OTP code',
        body: {
            type: 'object',
            required: ['email', 'otp'],
            additionalProperties: false,
            properties: {
                email: { type: 'string', format: 'email' },
                otp: { type: 'string', minLength: 1 },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                status: { type: 'boolean' },
                token: { type: ['string', 'null'] },
                user: authUserResponseSchema,
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/verify-email', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.verifyEmailOTP({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Email verified successfully', {
                status: response.status,
                token: response.token ?? null,
                user: response.user,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=verify-email.js.map