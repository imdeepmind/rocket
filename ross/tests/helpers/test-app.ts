import Fastify, {FastifyInstance} from 'fastify';

import authPlugin from '@/plugin/auth';
import cachePlugin from '@/plugin/cache';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';
import sspPlugin from '@/plugin/ssp';
import webhookPlugin from '@/plugin/webhook';

import {resolveConfig} from '@/lib/config/resolve';
import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';

import {registerRoutes} from '@/routes';

import {
  ApisConfig,
  AuthenticationConfig,
  CustomEndpointConfig,
  DatabaseConfig,
  ModelConfig,
  RbacConfig,
  ResolvedAppConfig,
} from '@/interfaces/config';

export const mockModels: Record<string, ModelConfig> = {
  users: {
    fields: {
      id: {type: 'integer', primaryKey: true, autoIncrement: true},
      name: {type: 'string'},
      email: {type: 'string'},
    },
  },
};

export const pgConfig: DatabaseConfig = {
  engine: 'postgres',
  connection: {url: 'postgresql://postgres:postgres@localhost:5432/postgres'},
};

export const sqliteConfig: DatabaseConfig = {
  engine: 'sqlite',
  connection: {url: ':memory:'},
};

export const mysqlConfig: DatabaseConfig = {
  engine: 'mysql',
  connection: {url: 'mysql://root:password@localhost:3306/rocket_db'},
};

export async function createTestApp(
  dbConfig: DatabaseConfig,
  models: Record<string, ModelConfig> = {},
  apis?: ApisConfig,
  customEndpoints?: Record<string, CustomEndpointConfig>,
  authentication?: AuthenticationConfig,
  apiVariants?: Record<string, {variants: string[]}>,
  rbac?: RbacConfig,
): Promise<FastifyInstance> {
  const inputConfig = {
    application: {name: 'Test App', logLevel: 'error' as const},
    docs: {
      openapi: {
        enabled: false,
        path: '/docs',
        info: {title: 'Test', description: 'Test', version: '1.0.0'},
      },
    },
    infrastructure: {database: dbConfig},
    data: {models},
    apis,
    customEndpoints,
    authentication,
    apiVariants,
    rbac,
  };

  // Route tests exercise the resolved (dense) configuration in dev mode,
  // mirroring what `startServer` does in production.
  const appConfig: ResolvedAppConfig = resolveConfig(inputConfig, {
    mode: 'dev',
  });

  const fastify = Fastify();
  fastify.appConfig = appConfig;

  registerErrorHandler(fastify);
  registerNotFoundHandler(fastify);

  await fastify.register(databasePlugin);
  await fastify.register(cachePlugin);
  await fastify.register(responsePlugin);
  await fastify.register(sspPlugin);
  await fastify.register(webhookPlugin);
  await fastify.register(authPlugin);

  if (appConfig.authentication.enabled) {
    (
      fastify as unknown as {
        jwt: {sign: (payload: Record<string, unknown>) => string};
      }
    ).jwt = {
      sign: (payload: Record<string, unknown>) =>
        Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url'),
    };

    fastify.addHook('onRequest', async request => {
      request.authenticate = async () => {
        const apiKeyHeader = request.headers['x-api-key'];
        if (
          appConfig.authentication.enabled &&
          appConfig.authentication.apiKey.enabled &&
          typeof apiKeyHeader === 'string' &&
          apiKeyHeader.length > 0
        ) {
          request.user = {
            id: 'api-key-user',
            email: null,
            apiKey: apiKeyHeader,
          };
          return;
        }

        const authHeader = request.headers.authorization;
        if (
          typeof authHeader !== 'string' ||
          !authHeader.startsWith('Bearer ')
        ) {
          throw Object.assign(
            new Error('Invalid or expired authentication token'),
            {statusCode: 401},
          );
        }
        try {
          const payload = JSON.parse(
            Buffer.from(authHeader.slice(7), 'base64url').toString('utf8'),
          ) as {id: string; email: string | null; [key: string]: unknown};
          request.user = payload;
        } catch {
          throw Object.assign(
            new Error('Invalid or expired authentication token'),
            {statusCode: 401},
          );
        }
      };
    });
  }

  if (Object.keys(models).length > 0 || apis || customEndpoints) {
    // Mirror the production lifecycle in startServer: SSP injection runs in
    // preHandler so auth has populated request.user and AJV has validated.
    fastify.addHook('preHandler', async request => {
      fastify.enforceSSP(request);
    });
    registerRoutes(fastify, appConfig);
  }
  await fastify.ready();
  return fastify;
}
