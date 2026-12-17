import { applyAuthHeaders, authUserResponseSchema, prepareAuthRoute, requireAuthInstance, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/backup-codes/verify`.
 */
export function registerMfaBackupCodesVerifyRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaBackupCodesVerify', {
        summary: 'Verify a single-use two-factor backup code',
        body: {
            type: 'object',
            required: ['code'],
            additionalProperties: false,
            properties: {
                code: { type: 'string', minLength: 1 },
                disableSession: { type: 'boolean' },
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
    app.post('/auth/mfa/backup-codes/verify', routeOptions, async (request, reply) => {
        try {
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.verifyBackupCode({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply
                .status(200)
                .send(app.buildResponse(200, 'Backup code verified', response));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-backup-codes-verify.js.map