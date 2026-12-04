import {apiKey} from '@better-auth/api-key';
import {betterAuth, BetterAuthOptions} from 'better-auth';
import {drizzleAdapter} from 'better-auth/adapters/drizzle';
import {bearer} from 'better-auth/plugins/bearer';
import {emailOTP} from 'better-auth/plugins/email-otp';
import {jwt} from 'better-auth/plugins/jwt';
import {twoFactor} from 'better-auth/plugins/two-factor';
import {FastifyInstance} from 'fastify';

import {DBEngine} from '@/interfaces/config';

import {parseDuration} from '@/utils/duration';

const DEFAULT_DEV_SECRET = 'ross-dev-better-auth-secret-change-in-production';

async function sendOtpEmail(
  fastify: FastifyInstance,
  email: string,
  subject: string,
  otp: string,
  label: string,
): Promise<void> {
  if (!fastify.communicate) {
    fastify.log.warn(
      {email, label},
      'Skipping OTP email delivery because integrations.email is not configured',
    );
    return;
  }
  const body = `Your ${label} code is: ${otp}`;
  const htmlBody = `<p>Your ${label} code is: <strong>${otp}</strong></p>`;
  await fastify.communicate.sendEmail(email, subject, htmlBody, body);
}

/**
 * Map a ROSS database engine identifier to Better Auth's Drizzle adapter provider.
 */
export function mapEngineToDrizzleProvider(
  engine: DBEngine,
): 'pg' | 'mysql' | 'sqlite' {
  switch (engine) {
    case 'postgres':
      return 'pg';
    case 'mysql':
      return 'mysql';
    case 'sqlite':
      return 'sqlite';
  }
}

/**
 * Instantiate the core Better Auth engine wired to `fastify.db`.
 */
export function createAuth(fastify: FastifyInstance) {
  const {authentication} = fastify.appConfig;
  const {engine} = fastify.appConfig.infrastructure.database;

  const secret =
    authentication.enabled && authentication.secret
      ? authentication.secret
      : DEFAULT_DEV_SECRET;
  const baseURL =
    fastify.appConfig.application.baseURL ||
    process.env.BETTER_AUTH_URL ||
    'http://localhost:3000';
  const trustedOrigins = authentication.enabled
    ? authentication.trustedOrigins
    : undefined;
  const roleField = fastify.appConfig.rbac?.enabled
    ? fastify.appConfig.rbac.roleField
    : undefined;

  const emailAndPasswordConfig = authentication.enabled
    ? authentication.providers?.emailAndPassword
    : undefined;
  const includeBearer =
    !authentication.enabled ||
    authentication.delivery === 'bearer' ||
    authentication.delivery === 'both';

  const mfaConfig = authentication.enabled ? authentication.mfa : undefined;
  const apiKeyConfig = authentication.enabled
    ? authentication.apiKey
    : undefined;
  const jwtConfig = authentication.enabled ? authentication.jwt : undefined;
  const normalizedBaseURL = baseURL.replace(/\/+$/, '');
  const appName = fastify.appConfig.application.name;

  const plugins = [
    ...(includeBearer ? [bearer()] : []),
    ...(emailAndPasswordConfig?.enabled
      ? [
          emailOTP({
            overrideDefaultEmailVerification: true,
            sendVerificationOnSignUp: true,
            changeEmail: {
              enabled: true,
            },
            expiresIn: Math.floor(
              parseDuration(emailAndPasswordConfig.otpExpiresIn ?? '5m') / 1000,
            ),
            sendVerificationOTP: async ({email, otp, type}) => {
              await sendOtpEmail(
                fastify,
                email,
                `${appName}: Your verification code`,
                otp,
                `${type} verification`,
              );
            },
          }),
        ]
      : []),
    ...(mfaConfig?.enabled
      ? [
          twoFactor({
            issuer: mfaConfig.issuer ?? appName,
            otpOptions: {
              period: Math.max(
                1,
                Math.round(parseDuration(mfaConfig.otpPeriod ?? '5m') / 60_000),
              ),
              sendOTP: async ({user, otp}) => {
                await sendOtpEmail(
                  fastify,
                  user.email,
                  `${appName}: Your two-factor authentication code`,
                  otp,
                  'two-factor authentication',
                );
              },
            },
          }),
        ]
      : []),
    ...(apiKeyConfig?.enabled
      ? [
          apiKey({
            enableSessionForAPIKeys: true,
            apiKeyHeaders: 'x-api-key',
            enableMetadata: true,
            ...(apiKeyConfig.prefix
              ? {defaultPrefix: apiKeyConfig.prefix}
              : {}),
            keyExpiration: {
              minExpiresIn: 0,
              ...(apiKeyConfig.defaultExpiresIn
                ? {
                    defaultExpiresIn: Math.floor(
                      parseDuration(apiKeyConfig.defaultExpiresIn) / 1000,
                    ),
                  }
                : {}),
            },
          }),
        ]
      : []),
    ...(jwtConfig?.enabled
      ? [
          jwt({
            jwt: {
              issuer: normalizedBaseURL,
              audience: normalizedBaseURL,
              ...(jwtConfig.expirationTime
                ? {expirationTime: jwtConfig.expirationTime}
                : {}),
            },
            ...(jwtConfig.rotationInterval || jwtConfig.gracePeriod
              ? {
                  jwks: {
                    ...(jwtConfig.rotationInterval
                      ? {
                          rotationInterval: Math.max(
                            1,
                            Math.floor(
                              parseDuration(jwtConfig.rotationInterval) / 1000,
                            ),
                          ),
                        }
                      : {}),
                    ...(jwtConfig.gracePeriod
                      ? {
                          gracePeriod: Math.max(
                            1,
                            Math.floor(
                              parseDuration(jwtConfig.gracePeriod) / 1000,
                            ),
                          ),
                        }
                      : {}),
                  },
                }
              : {}),
          }),
        ]
      : []),
  ];

  const socialEntries =
    authentication.enabled && authentication.providers?.social
      ? Object.entries(authentication.providers.social)
      : [];
  const socialProviders =
    socialEntries.length > 0
      ? (Object.fromEntries(
          socialEntries.map(([provider, cfg]) => [
            provider,
            {
              clientId: cfg.clientId,
              clientSecret: cfg.clientSecret,
              ...(cfg.scopes && cfg.scopes.length > 0
                ? {scope: cfg.scopes}
                : {}),
              redirectURI: `${normalizedBaseURL}/api/auth/sso/callback/${provider}`,
            },
          ]),
        ) as BetterAuthOptions['socialProviders'])
      : undefined;

  const cookieConfig = authentication.enabled
    ? authentication.session?.cookie
    : undefined;

  return betterAuth({
    appName,
    secret,
    baseURL,
    ...(trustedOrigins && trustedOrigins.length > 0 ? {trustedOrigins} : {}),
    ...(socialProviders ? {socialProviders} : {}),
    ...(cookieConfig
      ? {
          advanced: {
            ...(cookieConfig.prefix ? {cookiePrefix: cookieConfig.prefix} : {}),
            defaultCookieAttributes: {
              secure: cookieConfig.secure ?? false,
              httpOnly: cookieConfig.httpOnly ?? true,
              sameSite: cookieConfig.sameSite ?? 'lax',
              ...(cookieConfig.domain ? {domain: cookieConfig.domain} : {}),
            },
          },
        }
      : {}),
    database: drizzleAdapter(fastify.db.builder, {
      provider: mapEngineToDrizzleProvider(engine),
      schema: {
        ...fastify.db.tables,
        ...(fastify.db.tables.jwks ? {jwkss: fastify.db.tables.jwks} : {}),
      },
      usePlural: true,
    }),
    user: {
      deleteUser: {
        enabled: true,
      },
      ...(roleField
        ? {
            additionalFields: {
              [roleField]: {
                type: 'string',
                required: false,
                input: false,
              },
            },
          }
        : {}),
    },
    emailAndPassword: emailAndPasswordConfig
      ? {
          enabled: emailAndPasswordConfig.enabled ?? false,
          requireEmailVerification:
            emailAndPasswordConfig.requireEmailVerification ?? true,
          minPasswordLength: emailAndPasswordConfig.minPasswordLength ?? 8,
          maxPasswordLength: emailAndPasswordConfig.maxPasswordLength ?? 128,
        }
      : {
          enabled: false,
        },
    plugins,
  });
}

export type RossAuth = ReturnType<typeof createAuth>;
