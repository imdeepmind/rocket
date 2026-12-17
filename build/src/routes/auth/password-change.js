import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/password/change`.
 */
export function registerPasswordChangeRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'passwordChange', {
        summary: 'Change the authenticated user password',
        requireAuth: true,
        body: {
            type: 'object',
            required: ['currentPassword', 'newPassword'],
            additionalProperties: false,
            properties: {
                currentPassword: { type: 'string', minLength: 1 },
                newPassword: { type: 'string', minLength: 1 },
                revokeOtherSessions: { type: 'boolean' },
            },
        },
        responseDataSchema: {
            type: 'object',
            properties: {
                token: { type: ['string', 'null'] },
                user: authUserResponseSchema,
            },
        },
    });
    if (!routeOptions) {
        return;
    }
    app.post('/auth/password/change', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.changePassword({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Password changed successfully', {
                token: response.token ?? null,
                user: response.user,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=password-change.js.map