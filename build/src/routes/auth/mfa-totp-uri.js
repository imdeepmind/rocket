import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/totp/uri`.
 */
export function registerMfaTotpUriRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaTotpUri', {
        summary: 'Retrieve the TOTP provisioning URI for the authenticated user',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['password'],
            additionalProperties: false,
            properties: {
                password: { type: 'string', minLength: 1 },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                totpURI: { type: 'string' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/mfa/totp/uri', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.getTOTPURI({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'TOTP URI retrieved', {
                totpURI: response.totpURI,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-totp-uri.js.map