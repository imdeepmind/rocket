import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/enable`.
 */
export function registerMfaEnableRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaEnable', {
        summary: 'Enable two-factor authentication for the authenticated user',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['password'],
            additionalProperties: false,
            properties: {
                password: { type: 'string', minLength: 1 },
                method: { type: 'string', enum: ['totp', 'otp'] },
                issuer: { type: 'string', minLength: 1 },
            },
        },
        responseDataSchema: {
            type: 'object',
            additionalProperties: true,
            properties: {
                totpURI: { type: 'string' },
                backupCodes: {
                    type: 'array',
                    items: { type: 'string' },
                },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/mfa/enable', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.enableTwoFactor({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'Two-factor authentication enabled', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-enable.js.map