import {resolveConfig} from '@/lib/config/resolve';

import {
  AppConfigInput,
  AuthenticationConfigInput,
  ModelConfig,
  ResolvedAppConfig,
} from '@/interfaces/config';

export const TEST_AUTH_SECRET =
  'a-very-long-secret-used-for-testing-purposes!!';

export const TEST_AUTH_BASE_URL = 'https://auth.example.com';

export const authModels: Record<string, ModelConfig> = {
  posts: {
    fields: {
      id: {type: 'integer', primaryKey: true},
      title: {type: 'string', nullable: false},
    },
  },
};

export const betterAuthConfig: AuthenticationConfigInput = {
  enabled: true,
  secret: TEST_AUTH_SECRET,
  baseURL: TEST_AUTH_BASE_URL,
  delivery: 'both',
  providers: {
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
    },
  },
};

export function buildResolvedConfig(
  authentication: AppConfigInput['authentication'],
  overrides: Partial<AppConfigInput> = {},
): ResolvedAppConfig {
  return resolveConfig(
    {
      application: {name: 'Auth Test'},
      data: {models: authModels},
      authentication,
      ...overrides,
    },
    {mode: 'dev'},
  );
}

export function buildEnabledAuth(
  authenticationOverrides: Partial<AuthenticationConfigInput> = {},
  overrides: Partial<AppConfigInput> = {},
): ResolvedAppConfig {
  return buildResolvedConfig(
    {
      ...betterAuthConfig,
      ...authenticationOverrides,
    },
    overrides,
  );
}
