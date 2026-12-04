import {FastifyInstance} from 'fastify';

import {registerAccountsLinkRoute} from '@/routes/auth/accounts-link';
import {registerAccountsListRoute} from '@/routes/auth/accounts-list';
import {registerAccountsUnlinkRoute} from '@/routes/auth/accounts-unlink';
import {registerApiKeysCreateRoute} from '@/routes/auth/api-keys-create';
import {registerApiKeysDeleteRoute} from '@/routes/auth/api-keys-delete';
import {registerApiKeysGetRoute} from '@/routes/auth/api-keys-get';
import {registerApiKeysListRoute} from '@/routes/auth/api-keys-list';
import {registerApiKeysUpdateRoute} from '@/routes/auth/api-keys-update';
import {registerEmailChangeConfirmRoute} from '@/routes/auth/email-change-confirm';
import {registerEmailChangeRequestRoute} from '@/routes/auth/email-change-request';
import {registerJwtJwksRoute} from '@/routes/auth/jwt-jwks';
import {registerJwtTokenRoute} from '@/routes/auth/jwt-token';
import {registerLoginRoute} from '@/routes/auth/login';
import {registerLogoutRoute} from '@/routes/auth/logout';
import {registerMeRoute} from '@/routes/auth/me';
import {registerMeDeleteRoute} from '@/routes/auth/me-delete';
import {registerMeUpdateRoute} from '@/routes/auth/me-update';
import {registerMfaBackupCodesGenerateRoute} from '@/routes/auth/mfa-backup-codes-generate';
import {registerMfaBackupCodesVerifyRoute} from '@/routes/auth/mfa-backup-codes-verify';
import {registerMfaDisableRoute} from '@/routes/auth/mfa-disable';
import {registerMfaEnableRoute} from '@/routes/auth/mfa-enable';
import {registerMfaOtpSendRoute} from '@/routes/auth/mfa-otp-send';
import {registerMfaOtpVerifyRoute} from '@/routes/auth/mfa-otp-verify';
import {registerMfaTotpUriRoute} from '@/routes/auth/mfa-totp-uri';
import {registerMfaTotpVerifyRoute} from '@/routes/auth/mfa-totp-verify';
import {registerPasswordChangeRoute} from '@/routes/auth/password-change';
import {registerPasswordForgotRoute} from '@/routes/auth/password-forgot';
import {registerPasswordResetRoute} from '@/routes/auth/password-reset';
import {registerPasswordVerifyRoute} from '@/routes/auth/password-verify';
import {registerRegisterRoute} from '@/routes/auth/register';
import {registerSessionsListRoute} from '@/routes/auth/sessions-list';
import {registerSessionsRevokeRoute} from '@/routes/auth/sessions-revoke';
import {registerSessionsRevokeAllRoute} from '@/routes/auth/sessions-revoke-all';
import {registerSessionsRevokeOthersRoute} from '@/routes/auth/sessions-revoke-others';
import {registerSsoCallbackRoute} from '@/routes/auth/sso-callback';
import {registerSsoSignInRoute} from '@/routes/auth/sso-sign-in';
import {registerVerifyEmailRoute} from '@/routes/auth/verify-email';
import {registerVerifyEmailSendRoute} from '@/routes/auth/verify-email-send';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register all enabled authentication routes on the Fastify instance.
 */
export function registerAuthRoutes(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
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
