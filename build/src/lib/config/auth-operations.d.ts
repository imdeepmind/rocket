import { AppConfig, ResolvedAppConfig } from '../../interfaces/config.js';
export type AuthRouteGroup = 'core' | 'emailAndPassword' | 'mfa' | 'apiKey' | 'jwt' | 'social';
export interface AuthOperationDefinition {
    operation: string;
    group: AuthRouteGroup;
    requireAuth: boolean;
    tag: string;
}
export declare const AUTH_OPERATIONS: readonly AuthOperationDefinition[];
export declare const AUTH_OPERATION_MAP: Readonly<Record<string, AuthOperationDefinition>>;
/**
 * Return the auth operations enabled by `config.authentication`.
 */
export declare function getEnabledAuthOperations(config: AppConfig | ResolvedAppConfig): AuthOperationDefinition[];
