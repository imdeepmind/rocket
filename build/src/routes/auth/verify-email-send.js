import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/verify-email/send`.
 */
export function registerVerifyEmailSendRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'verifyEmailSend', {
        summary: 'Send an email verification OTP code',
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
    app.post('/auth/verify-email/send', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.sendVerificationOTP({
                body: {
                    email: request.body.email,
                    type: 'email-verification',
                },
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Verification OTP sent', {
                success: response.success,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=verify-email-send.js.map