import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/password/forgot`.
 */
export function registerPasswordForgotRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'passwordForgot', {
        summary: 'Request a password reset OTP via email',
        body: {
            type: 'object',
            required: ['email'],
            additionalProperties: false,
            properties: {
                email: { type: 'string', format: 'email' },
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
    app.post('/auth/password/forgot', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.requestPasswordResetEmailOTP({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Password reset OTP sent', {
                success: response.success,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=password-forgot.js.map