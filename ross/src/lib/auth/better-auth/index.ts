import {betterAuth} from 'better-auth';
import {drizzleAdapter} from 'better-auth/adapters/drizzle';
import {bearer} from 'better-auth/plugins/bearer';
import {emailOTP} from 'better-auth/plugins/email-otp';
import {FastifyInstance} from 'fastify';

import {DBEngine} from '@/interfaces/config';

import {parseDuration} from '@/utils/duration';

const DEFAULT_DEV_SECRET = 'ross-dev-better-auth-secret-change-in-production';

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
    (authentication.enabled && authentication.baseURL) ||
    process.env.BETTER_AUTH_URL ||
    'http://localhost:3000';
  const trustedOrigins = authentication.enabled
    ? authentication.trustedOrigins
    : undefined;
  const roleField = fastify.appConfig.rbac?.enabled
    ? fastify.appConfig.rbac.roleField
    : undefined;

  const emailAndPasswordConfig = authentication.enabled
    ? authentication.providers.emailAndPassword
    : undefined;
  const includeBearer =
    !authentication.enabled ||
    authentication.delivery === 'bearer' ||
    authentication.delivery === 'both';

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
              parseDuration(emailAndPasswordConfig.otpExpiresIn) / 1000,
            ),
            sendVerificationOTP: async ({email, otp, type}) => {
              if (!fastify.communicate) {
                fastify.log.warn(
                  {email, type},
                  'Skipping OTP email delivery because integrations.email is not configured',
                );
                return;
              }
              const appName = fastify.appConfig.application.name;
              const subject = `${appName}: Your verification code`;
              const body = `Your ${type} verification code is: ${otp}`;
              const htmlBody = `<p>Your ${type} verification code is: <strong>${otp}</strong></p>`;
              await fastify.communicate.sendEmail(
                email,
                subject,
                htmlBody,
                body,
              );
            },
          }),
        ]
      : []),
  ];

  return betterAuth({
    secret,
    baseURL,
    ...(trustedOrigins && trustedOrigins.length > 0 ? {trustedOrigins} : {}),
    database: drizzleAdapter(fastify.db.builder, {
      provider: mapEngineToDrizzleProvider(engine),
      schema: fastify.db.tables,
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
          enabled: emailAndPasswordConfig.enabled,
          requireEmailVerification:
            emailAndPasswordConfig.requireEmailVerification,
          minPasswordLength: emailAndPasswordConfig.minPasswordLength,
          maxPasswordLength: emailAndPasswordConfig.maxPasswordLength,
        }
      : {
          enabled: true,
        },
    plugins,
  });
}

export type RossAuth = ReturnType<typeof createAuth>;
