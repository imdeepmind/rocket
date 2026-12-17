import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/totp/verify`.
 */
export function registerMfaTotpVerifyRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaTotpVerify', {
        summary: 'Verify a TOTP code to complete setup or MFA login',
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
            additionalProperties: true,
            properties: {
                token: { type: 'string' },
                user: authUserResponseSchema,
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/mfa/totp/verify', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.verifyTOTP({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'TOTP verified', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-totp-verify.js.map