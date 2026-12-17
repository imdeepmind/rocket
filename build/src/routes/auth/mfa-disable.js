import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/disable`.
 */
export function registerMfaDisableRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaDisable', {
        summary: 'Disable two-factor authentication for the authenticated user',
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
                status: { type: 'boolean' },
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/mfa/disable', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.disableTwoFactor({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Two-factor authentication disabled', {
                status: response.status,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-disable.js.map