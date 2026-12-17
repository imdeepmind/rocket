import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/email/change/request`.
 */
export function registerEmailChangeRequestRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'emailChangeRequest', {
        summary: 'Request an OTP code to change the authenticated user email',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['newEmail'],
            additionalProperties: false,
            properties: {
                newEmail: { type: 'string', format: 'email' },
                otp: { type: 'string', minLength: 1 },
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
    app.post('/auth/email/change/request', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.requestEmailChangeEmailOTP({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Email change OTP sent', {
                success: response.success,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=email-change-request.js.map