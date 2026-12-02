import {betterAuth} from 'better-auth';
import {drizzleAdapter} from 'better-auth/adapters/drizzle';
import {bearer} from 'better-auth/plugins/bearer';
import {FastifyInstance} from 'fastify';

import {DBEngine} from '@/interfaces/config';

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

  return betterAuth({
    secret,
    baseURL,
    ...(trustedOrigins && trustedOrigins.length > 0 ? {trustedOrigins} : {}),
    database: drizzleAdapter(fastify.db.builder, {
      provider: mapEngineToDrizzleProvider(engine),
      schema: fastify.db.tables,
      usePlural: true,
    }),
    ...(roleField
      ? {
          user: {
            additionalFields: {
              [roleField]: {
                type: 'string',
                required: false,
              },
            },
          },
        }
      : {}),
    emailAndPassword: {
      enabled: true,
    },
    plugins: [bearer()],
  });
}

export type RossAuth = ReturnType<typeof createAuth>;
