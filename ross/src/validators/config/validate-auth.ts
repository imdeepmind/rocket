import {
  getLockedUserFields,
  isInjectedAuthModel,
  RESERVED_AUTH_MODEL_NAMES,
} from '@/lib/auth/better-auth/models';

import {AppConfig} from '@/interfaces/config';

function validateAbsoluteUrl(
  errors: string[],
  value: string | undefined,
  pointer: string,
): URL | undefined {
  if (!value) return undefined;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    errors.push(`${pointer}: must be an absolute URL`);
    return undefined;
  }

  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';

  if (url.protocol !== 'https:' && !isLocal) {
    errors.push(
      `${pointer}: must use https (http is only allowed for localhost)`,
    );
  }

  return url;
}

function validateAuthConstraints(config: AppConfig): string[] {
  const errors: string[] = [];

  const authentication = config.authentication;

  if (!authentication || authentication.enabled !== true) {
    return errors;
  }

  if (!authentication.secret || authentication.secret.length < 32) {
    errors.push(
      '/authentication/secret: secret must be at least 32 characters long',
    );
  }

  if (!config.application?.baseURL) {
    errors.push(
      '/application/baseURL: baseURL is required when authentication is enabled',
    );
  } else {
    validateAbsoluteUrl(
      errors,
      config.application.baseURL,
      '/application/baseURL',
    );
  }

  authentication.trustedOrigins?.forEach((origin, index) => {
    validateAbsoluteUrl(
      errors,
      origin,
      `/authentication/trustedOrigins/${index}`,
    );
  });

  const emailAndPassword = authentication.providers?.emailAndPassword;
  const emailAndPasswordEnabled = emailAndPassword?.enabled === true;

  if (
    emailAndPassword?.minPasswordLength !== undefined &&
    emailAndPassword?.maxPasswordLength !== undefined &&
    emailAndPassword.minPasswordLength > emailAndPassword.maxPasswordLength
  ) {
    errors.push(
      '/authentication/providers/emailAndPassword: minPasswordLength must not exceed maxPasswordLength',
    );
  }

  if (emailAndPasswordEnabled && !config.integrations?.email) {
    errors.push(
      '/authentication/providers/emailAndPassword/enabled: integrations.email must be configured when emailAndPassword is enabled',
    );
  }

  if (authentication.mfa?.enabled && !config.integrations?.email) {
    errors.push(
      '/authentication/mfa/enabled: integrations.email must be configured when mfa is enabled',
    );
  }

  if (authentication.mfa?.enabled && !emailAndPasswordEnabled) {
    errors.push(
      '/authentication/mfa/enabled: authentication.providers.emailAndPassword must be enabled when mfa is enabled',
    );
  }

  const hasSocialProviders =
    Object.keys(authentication.providers?.social ?? {}).length > 0;
  const hasApiKey = authentication.apiKey?.enabled === true;

  if (!emailAndPasswordEnabled && !hasSocialProviders && !hasApiKey) {
    errors.push(
      '/authentication/providers: at least one authentication method must be enabled',
    );
  }

  for (const [modelName, model] of Object.entries(config.data.models)) {
    if (
      RESERVED_AUTH_MODEL_NAMES.has(modelName) &&
      !isInjectedAuthModel(model)
    ) {
      errors.push(
        `/data/models/${modelName}: model name "${modelName}" is reserved when authentication is enabled`,
      );
    }
  }

  const userModel = config.data.models.users;
  if (userModel && !isInjectedAuthModel(userModel)) {
    const lockedFields = getLockedUserFields(authentication);
    for (const fieldName of Object.keys(userModel.fields)) {
      if (lockedFields.has(fieldName)) {
        errors.push(
          `/data/models/users/fields/${fieldName}: core auth field "${fieldName}" cannot be overridden`,
        );
      }
    }
  }

  return errors;
}

export default validateAuthConstraints;
