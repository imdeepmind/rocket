import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/otp/verify`.
 */
export function registerMfaOtpVerifyRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaOtpVerify', {
        summary: 'Verify a two-factor authentication email OTP code',
        body: {
            type: 'object',
            required: ['code'],
            additionalProperties: false,
            properties: {
                code: { type: 'string', minLength: 1 },
                trustDevice: { type: 'boolean' },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                token: { type: 'string' },
                user: authUserResponseSchema,
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/mfa/otp/verify', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.verifyTwoFactorOTP({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'Two-factor OTP verified', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-otp-verify.js.map