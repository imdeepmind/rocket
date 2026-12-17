import { applyAuthHeaders, prepareAuthRoute, requireAuthInstance, requireSession, sendAuthError, toAuthHeaders, } from '../../routes/auth/_shared.js';
/**
 * Register `POST /auth/mfa/backup-codes/generate`.
 */
export function registerMfaBackupCodesGenerateRoute(app, config) {
    const routeOptions = prepareAuthRoute(app, config, 'mfaBackupCodesGenerate', {
        summary: 'Generate a new set of two-factor backup codes',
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
    app.post('/auth/mfa/backup-codes/generate', routeOptions, async (request, reply) => {
        try {
            await requireSession(request);
            const auth = requireAuthInstance(app);
            const { headers, response } = await auth.api.generateBackupCodes({
                body: request.body,
                headers: toAuthHeaders(request),
                returnHeaders: true,
            });
            applyAuthHeaders(reply, headers);
            return reply.status(200).send(app.buildResponse(200, 'Backup codes generated', {
                status: response.status,
                backupCodes: response.backupCodes,
            }));
        }
        catch (err) {
            return sendAuthError(app, reply, err);
        }
    });
}
//# sourceMappingURL=mfa-backup-codes-generate.js.map