import {apiKey} from '@better-auth/api-key';
import {betterAuth, BetterAuthOptions} from 'better-auth';
import {drizzleAdapter} from 'better-auth/adapters/drizzle';
import {bearer} from 'better-auth/plugins/bearer';
import {emailOTP} from 'better-auth/plugins/email-otp';
import {jwt} from 'better-auth/plugins/jwt';
import {twoFactor} from 'better-auth/plugins/two-factor';
import {FastifyInstance} from 'fastify';

import {
  OtpEmailTemplateInput,
  OtpEmailType,
  renderOtpEmail,
} from '@/lib/email/templates';

import {DBEngine} from '@/interfaces/config';

import {parseDuration} from '@/utils/duration';

import {createSecondaryStorage} from './secondary-storage';

async function sendOtpEmail(
  fastify: FastifyInstance,
  email: string,
  input: OtpEmailTemplateInput,
): Promise<void> {
  const {subject, html, text} = renderOtpEmail(input);
  await fastify.communicate.sendEmail(email, subject, html, text);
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

  if (!authentication.enabled || !authentication.secret) {
    throw new Error(
      'createAuth requires authentication.enabled=true and a configured authentication.secret',
    );
  }

  const secret = authentication.secret;
  const baseURL =
    fastify.appConfig.application.baseURL ||
    process.env.BETTER_AUTH_URL ||
    'http://localhost:3000';
  const trustedOrigins = authentication.trustedOrigins;
  const roleField = fastify.appConfig.rbac?.enabled
    ? fastify.appConfig.rbac.roleField
    : undefined;

  const emailAndPasswordConfig = authentication.providers?.emailAndPassword;
  const includeBearer =
    authentication.delivery === 'bearer' || authentication.delivery === 'both';

  const mfaConfig = authentication.mfa;
  const apiKeyConfig = authentication.apiKey;
  const jwtConfig = authentication.jwt;
  const normalizedBaseURL = baseURL.replace(/\/+$/, '');
  const appName = fastify.appConfig.application.name;

  const plugins = [
    ...(includeBearer ? [bearer()] : []),
    ...(emailAndPasswordConfig?.enabled
      ? (() => {
          const otpExpiresIn = emailAndPasswordConfig.otpExpiresIn ?? '5m';
          return [
            emailOTP({
              overrideDefaultEmailVerification: true,
              sendVerificationOnSignUp: true,
              changeEmail: {
                enabled: true,
              },
              expiresIn: Math.floor(parseDuration(otpExpiresIn) / 1000),
              sendVerificationOTP: async ({email, otp, type}) => {
                await sendOtpEmail(fastify, email, {
                  type: type as OtpEmailType,
                  appName,
                  otp,
                  expiresIn: otpExpiresIn,
                });
              },
            }),
          ];
        })()
      : []),
    ...(mfaConfig?.enabled
      ? (() => {
          const otpPeriod = mfaConfig.otpPeriod ?? '5m';
          return [
            twoFactor({
              issuer: mfaConfig.issuer ?? appName,
              otpOptions: {
                period: Math.max(
                  1,
                  Math.round(parseDuration(otpPeriod) / 60_000),
                ),
                sendOTP: async ({user, otp}) => {
                  await sendOtpEmail(fastify, user.email, {
                    type: 'mfa-otp',
                    appName,
                    otp,
                    expiresIn: otpPeriod,
                  });
                },
              },
            }),
          ];
        })()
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

  const socialEntries = authentication.providers?.social
    ? Object.entries(authentication.providers.social)
    : [];
  const socialProviders =
    socialEntries.length > 0
      ? (Object.fromEntries(
          socialEntries.map(([provider, cfg]) => {
            const {scopes, ...rest} = cfg;
            return [
              provider,
              {
                ...rest,
                ...(scopes && scopes.length > 0 ? {scope: scopes} : {}),
                redirectURI: `${normalizedBaseURL}/api/auth/sso/callback/${provider}`,
              },
            ];
          }),
        ) as BetterAuthOptions['socialProviders'])
      : undefined;

  const sessionConfig = authentication.session;
  const cookieConfig = sessionConfig?.cookie;
  const useSecondaryStorage =
    sessionConfig?.storeInDatabase === false && Boolean(fastify.cache);

  const sessionOptions = {
    ...(sessionConfig?.expiresIn
      ? {expiresIn: Math.floor(parseDuration(sessionConfig.expiresIn) / 1000)}
      : {}),
    ...(sessionConfig?.updateAge
      ? {updateAge: Math.floor(parseDuration(sessionConfig.updateAge) / 1000)}
      : {}),
    ...(sessionConfig?.storeInDatabase === false
      ? {storeSessionInDatabase: false}
      : {}),
  };

  const rateLimitConfig = authentication.rateLimit;
  const rateLimitOptions = rateLimitConfig
    ? {
        ...(rateLimitConfig.enabled !== undefined
          ? {enabled: rateLimitConfig.enabled}
          : {}),
        ...(rateLimitConfig.window !== undefined
          ? {window: Math.floor(parseDuration(rateLimitConfig.window) / 1000)}
          : {}),
        ...(rateLimitConfig.max !== undefined
          ? {max: rateLimitConfig.max}
          : {}),
      }
    : undefined;

  return betterAuth({
    appName,
    secret,
    baseURL,
    ...(trustedOrigins && trustedOrigins.length > 0 ? {trustedOrigins} : {}),
    ...(socialProviders ? {socialProviders} : {}),
    ...(useSecondaryStorage
      ? {secondaryStorage: createSecondaryStorage(fastify.cache)}
      : {}),
    ...(Object.keys(sessionOptions).length > 0
      ? {session: sessionOptions}
      : {}),
    ...(rateLimitOptions && Object.keys(rateLimitOptions).length > 0
      ? {rateLimit: rateLimitOptions}
      : {}),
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
