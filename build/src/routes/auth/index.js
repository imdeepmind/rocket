import { registerAccountsLinkRoute } from '../../routes/auth/accounts-link.js';
import { registerAccountsListRoute } from '../../routes/auth/accounts-list.js';
import { registerAccountsUnlinkRoute } from '../../routes/auth/accounts-unlink.js';
import { registerApiKeysCreateRoute } from '../../routes/auth/api-keys-create.js';
import { registerApiKeysDeleteRoute } from '../../routes/auth/api-keys-delete.js';
import { registerApiKeysGetRoute } from '../../routes/auth/api-keys-get.js';
import { registerApiKeysListRoute } from '../../routes/auth/api-keys-list.js';
import { registerApiKeysUpdateRoute } from '../../routes/auth/api-keys-update.js';
import { registerEmailChangeConfirmRoute } from '../../routes/auth/email-change-confirm.js';
import { registerEmailChangeRequestRoute } from '../../routes/auth/email-change-request.js';
import { registerJwtJwksRoute } from '../../routes/auth/jwt-jwks.js';
import { registerJwtTokenRoute } from '../../routes/auth/jwt-token.js';
import { registerLoginRoute } from '../../routes/auth/login.js';
import { registerLogoutRoute } from '../../routes/auth/logout.js';
import { registerMeRoute } from '../../routes/auth/me.js';
import { registerMeDeleteRoute } from '../../routes/auth/me-delete.js';
import { registerMeUpdateRoute } from '../../routes/auth/me-update.js';
import { registerMfaBackupCodesGenerateRoute } from '../../routes/auth/mfa-backup-codes-generate.js';
import { registerMfaBackupCodesVerifyRoute } from '../../routes/auth/mfa-backup-codes-verify.js';
import { registerMfaDisableRoute } from '../../routes/auth/mfa-disable.js';
import { registerMfaEnableRoute } from '../../routes/auth/mfa-enable.js';
import { registerMfaOtpSendRoute } from '../../routes/auth/mfa-otp-send.js';
import { registerMfaOtpVerifyRoute } from '../../routes/auth/mfa-otp-verify.js';
import { registerMfaTotpUriRoute } from '../../routes/auth/mfa-totp-uri.js';
import { registerMfaTotpVerifyRoute } from '../../routes/auth/mfa-totp-verify.js';
import { registerPasswordChangeRoute } from '../../routes/auth/password-change.js';
import { registerPasswordForgotRoute } from '../../routes/auth/password-forgot.js';
import { registerPasswordResetRoute } from '../../routes/auth/password-reset.js';
import { registerPasswordVerifyRoute } from '../../routes/auth/password-verify.js';
import { registerRegisterRoute } from '../../routes/auth/register.js';
import { registerSessionsListRoute } from '../../routes/auth/sessions-list.js';
import { registerSessionsRevokeRoute } from '../../routes/auth/sessions-revoke.js';
import { registerSessionsRevokeAllRoute } from '../../routes/auth/sessions-revoke-all.js';
import { registerSessionsRevokeOthersRoute } from '../../routes/auth/sessions-revoke-others.js';
import { registerSsoCallbackRoute } from '../../routes/auth/sso-callback.js';
import { registerSsoSignInRoute } from '../../routes/auth/sso-sign-in.js';
import { registerVerifyEmailRoute } from '../../routes/auth/verify-email.js';
import { registerVerifyEmailSendRoute } from '../../routes/auth/verify-email-send.js';
/**
 * Register all enabled authentication routes on the Fastify instance.
 */
export function registerAuthRoutes(app, config) {
    if (!config.authentication.enabled) {
        return;
    }
    registerMeRoute(app, config);
    registerMeUpdateRoute(app, config);
    registerMeDeleteRoute(app, config);
    registerLogoutRoute(app, config);
    registerSessionsListRoute(app, config);
    registerSessionsRevokeRoute(app, config);
    registerSessionsRevokeAllRoute(app, config);
    registerSessionsRevokeOthersRoute(app, config);
    registerAccountsListRoute(app, config);
    registerAccountsLinkRoute(app, config);
    registerAccountsUnlinkRoute(app, config);
    if (config.authentication.providers?.emailAndPassword?.enabled) {
        registerRegisterRoute(app, config);
        registerLoginRoute(app, config);
        registerVerifyEmailSendRoute(app, config);
        registerVerifyEmailRoute(app, config);
        registerPasswordForgotRoute(app, config);
        registerPasswordResetRoute(app, config);
        registerPasswordChangeRoute(app, config);
        registerPasswordVerifyRoute(app, config);
        registerEmailChangeRequestRoute(app, config);
        registerEmailChangeConfirmRoute(app, config);
    }
    if (config.authentication.mfa?.enabled) {
        registerMfaEnableRoute(app, config);
        registerMfaDisableRoute(app, config);
        registerMfaOtpSendRoute(app, config);
        registerMfaOtpVerifyRoute(app, config);
        registerMfaTotpUriRoute(app, config);
        registerMfaTotpVerifyRoute(app, config);
        registerMfaBackupCodesGenerateRoute(app, config);
        registerMfaBackupCodesVerifyRoute(app, config);
    }
    if (config.authentication.apiKey?.enabled) {
        registerApiKeysCreateRoute(app, config);
        registerApiKeysListRoute(app, config);
        registerApiKeysGetRoute(app, config);
        registerApiKeysUpdateRoute(app, config);
        registerApiKeysDeleteRoute(app, config);
    }
    if (config.authentication.jwt?.enabled) {
        registerJwtTokenRoute(app, config);
        registerJwtJwksRoute(app, config);
    }
    if (Object.keys(config.authentication.providers?.social ?? {}).length > 0) {
        registerSsoSignInRoute(app, config);
        registerSsoCallbackRoute(app, config);
    }
}
//# sourceMappingURL=index.js.map