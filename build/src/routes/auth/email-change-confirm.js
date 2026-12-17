import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/email/change/confirm`.
 */
export function registerEmailChangeConfirmRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'emailChangeConfirm', {
        summary: 'Confirm an email change using an OTP code',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['newEmail', 'otp'],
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
    app.post('/auth/email/change/confirm', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.changeEmailEmailOTP({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Email changed successfully', {
                success: response.success,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=email-change-confirm.js.map