export const AUTH_OPERATIONS = [
    // Core (always registered when authentication.enabled)
    { operation: 'me', group: 'core', requireAuth: true, tag: 'Profile' },
    { operation: 'meUpdate', group: 'core', requireAuth: true, tag: 'Profile' },
    { operation: 'meDelete', group: 'core', requireAuth: true, tag: 'Profile' },
    { operation: 'logout', group: 'core', requireAuth: true, tag: 'Login' },
    {
        operation: 'sessionsList',
        group: 'core',
        requireAuth: true,
        tag: 'Sessions',
    },
    {
        operation: 'sessionsRevoke',
        group: 'core',
        requireAuth: true,
        tag: 'Sessions',
    },
    {
        operation: 'sessionsRevokeAll',
        group: 'core',
        requireAuth: true,
        tag: 'Sessions',
    },
    {
        operation: 'sessionsRevokeOthers',
        group: 'core',
        requireAuth: true,
        tag: 'Sessions',
    },
    {
        operation: 'accountsList',
        group: 'core',
        requireAuth: true,
        tag: 'Accounts',
    },
    {
        operation: 'accountsLink',
        group: 'core',
        requireAuth: true,
        tag: 'Accounts',
    },
    {
        operation: 'accountsUnlink',
        group: 'core',
        requireAuth: true,
        tag: 'Accounts',
    },
    // Email & password
    {
        operation: 'register',
        group: 'emailAndPassword',
        requireAuth: false,
        tag: 'Register',
    },
    {
        operation: 'login',
        group: 'emailAndPassword',
        requireAuth: false,
        tag: 'Login',
    },
    {
        operation: 'verifyEmailSend',
        group: 'emailAndPassword',
        requireAuth: false,
        tag: 'OTP',
    },
    {
        operation: 'verifyEmail',
        group: 'emailAndPassword',
        requireAuth: false,
        tag: 'OTP',
    },
    {
        operation: 'passwordForgot',
        group: 'emailAndPassword',
        requireAuth: false,
        tag: 'Password',
    },
    {
        operation: 'passwordReset',
        group: 'emailAndPassword',
        requireAuth: false,
        tag: 'Password',
    },
    {
        operation: 'passwordChange',
        group: 'emailAndPassword',
        requireAuth: true,
        tag: 'Password',
    },
    {
        operation: 'passwordVerify',
        group: 'emailAndPassword',
        requireAuth: true,
        tag: 'Password',
    },
    {
        operation: 'emailChangeRequest',
        group: 'emailAndPassword',
        requireAuth: true,
        tag: 'Profile',
    },
    {
        operation: 'emailChangeConfirm',
        group: 'emailAndPassword',
        requireAuth: true,
        tag: 'Profile',
    },
    // MFA
    { operation: 'mfaEnable', group: 'mfa', requireAuth: true, tag: 'MFA' },
    { operation: 'mfaDisable', group: 'mfa', requireAuth: true, tag: 'MFA' },
    { operation: 'mfaOtpSend', group: 'mfa', requireAuth: false, tag: 'MFA' },
    { operation: 'mfaOtpVerify', group: 'mfa', requireAuth: false, tag: 'MFA' },
    { operation: 'mfaTotpUri', group: 'mfa', requireAuth: true, tag: 'MFA' },
    { operation: 'mfaTotpVerify', group: 'mfa', requireAuth: false, tag: 'MFA' },
    {
        operation: 'mfaBackupCodesGenerate',
        group: 'mfa',
        requireAuth: true,
        tag: 'MFA',
    },
    {
        operation: 'mfaBackupCodesVerify',
        group: 'mfa',
        requireAuth: false,
        tag: 'MFA',
    },
    // API keys
    {
        operation: 'apiKeysCreate',
        group: 'apiKey',
        requireAuth: true,
        tag: 'API Keys',
    },
    {
        operation: 'apiKeysList',
        group: 'apiKey',
        requireAuth: true,
        tag: 'API Keys',
    },
    {
        operation: 'apiKeysGet',
        group: 'apiKey',
        requireAuth: true,
        tag: 'API Keys',
    },
    {
        operation: 'apiKeysUpdate',
        group: 'apiKey',
        requireAuth: true,
        tag: 'API Keys',
    },
    {
        operation: 'apiKeysDelete',
        group: 'apiKey',
        requireAuth: true,
        tag: 'API Keys',
    },
    // JWT & JWKS
    {
        operation: 'jwtToken',
        group: 'jwt',
        requireAuth: true,
        tag: 'Auth - JWT',
    },
    {
        operation: 'jwtJwks',
        group: 'jwt',
        requireAuth: false,
        tag: 'Auth - JWT',
    },
    // Social SSO
    { operation: 'ssoSignIn', group: 'social', requireAuth: false, tag: 'SSO' },
    { operation: 'ssoCallback', group: 'social', requireAuth: false, tag: 'SSO' },
];
export const AUTH_OPERATION_MAP = Object.fromEntries(AUTH_OPERATIONS.map(def => [def.operation, def]));
/**
 * Return the auth operations enabled by `config.authentication`.
 */
export function getEnabledAuthOperations(config) {
    const auth = config.authentication;
    if (!auth?.enabled) {
        return [];
    }
    const hasEmailAndPassword = Boolean(auth.providers?.emailAndPassword?.enabled);
    const hasMfa = Boolean(auth.mfa?.enabled);
    const hasApiKey = Boolean(auth.apiKey?.enabled);
    const hasJwt = Boolean(auth.jwt?.enabled);
    const hasSocial = Object.keys(auth.providers?.social ?? {}).length > 0;
    return AUTH_OPERATIONS.filter(def => {
        switch (def.group) {
            case 'core':
                return true;
            case 'emailAndPassword':
                return hasEmailAndPassword;
            case 'mfa':
                return hasMfa;
            case 'apiKey':
                return hasApiKey;
            case 'jwt':
                return hasJwt;
            case 'social':
                return hasSocial;
        }
    });
}
//# sourceMappingURL=auth-operations.js.map