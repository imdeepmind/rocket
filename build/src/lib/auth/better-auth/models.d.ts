import { RbacConfig, ResolvedAppConfig, ResolvedAuthenticationConfig, ResolvedModelConfig } from '../../../interfaces/config.js';
export declare const AUTH_USER_MODEL = "users";
export declare const INTERNAL_AUTH_MODELS: Set<string>;
export declare const LOCKED_USER_CORE_FIELDS: Set<string>;
export declare function getLockedUserFields(authentication: ResolvedAuthenticationConfig | {
    enabled?: boolean;
    mfa?: {
        enabled?: boolean;
    };
} | undefined): Set<string>;
export declare function getProtectedUserWriteFields(config: ResolvedAppConfig): Set<string>;
export declare function isInjectedAuthModel(model: unknown): boolean;
/**
 * Inject Better Auth core and enabled plugin models (`user`, `session`,
 * `account`, `verification`, and optionally `apikey`, `twoFactor`, and `jwks`).
 */
export declare function buildInjectedAuthModels(params: {
    authentication: Extract<ResolvedAuthenticationConfig, {
        enabled: true;
    }>;
    rbac?: RbacConfig;
    userOverride?: ResolvedModelConfig;
}): Record<string, ResolvedModelConfig>;
