import Fastify, {FastifyInstance} from 'fastify';

import auditPlugin from '@/plugin/audit';
import authPlugin from '@/plugin/auth';
import cachePlugin from '@/plugin/cache';
import communicatePlugin from '@/plugin/communicate';
import corsPlugin from '@/plugin/cors';
import dbPlugin from '@/plugin/database';
import rateLimitPlugin from '@/plugin/rate-limit';
import responsePlugin from '@/plugin/response';
import sspPlugin from '@/plugin/ssp';
import storagePlugin from '@/plugin/storage';
import swaggerPlugin from '@/plugin/swagger';
import webhookPlugin from '@/plugin/webhook';

import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';
import {RouteInfo} from '@/lib/server/welcome';

import {registerRoutes} from '@/routes';
import {registerHealthRoute} from '@/routes/health';

import {ResolvedAppConfig} from '@/interfaces/config';

export interface StartServerResult {
  app: FastifyInstance;
  routes: RouteInfo[];
}

export async function startServer(
  resolvedConfig: ResolvedAppConfig,
): Promise<StartServerResult> {
  const routes: RouteInfo[] = [];

  const app: FastifyInstance = Fastify({
    logger: {
      level: resolvedConfig.application.logLevel,
      transport: {
        target: 'pino-pretty',
        options: {
          translateTime: 'HH:MM:ss Z',
          ignore: 'pid,hostname',
        },
      },
    },
  });

  app.appConfig = resolvedConfig;

  // Must be installed before routes are registered, otherwise Fastify keeps
  // the default error handler for those routes.
  registerErrorHandler(app);
  registerNotFoundHandler(app);

  // Track each registered route
  app.addHook('onRoute', routeOptions => {
    routes.push({
      method: Array.isArray(routeOptions.method)
        ? routeOptions.method.join('/')
        : routeOptions.method,
      url: routeOptions.url,
      apiIdentifier: (routeOptions.config as {apiIdentifier?: string})
        ?.apiIdentifier,
    });
  });

  // config-driven DB
  await app.register(dbPlugin);

  // config-driven cache (Redis or NodeCache)
  await app.register(cachePlugin);

  // config-driven storage (S3)
  await app.register(storagePlugin);

  // config-driven integrations (email)
  if (resolvedConfig.integrations?.email) {
    await app.register(communicatePlugin);
  }

  // config-driven rate limit
  if (resolvedConfig.application.rateLimit.enabled) {
    await app.register(rateLimitPlugin);
  }

  // config-driven cors
  if (resolvedConfig.application.cors.enabled) {
    await app.register(corsPlugin);
  }

  await app.register(responsePlugin);
  await app.register(sspPlugin);
  await app.register(webhookPlugin);
  await app.register(authPlugin);
  if (resolvedConfig.audit.enabled) {
    await app.register(auditPlugin);
  }
  // register swagger
  if (resolvedConfig.docs.openapi.enabled) {
    await app.register(swaggerPlugin);
  }

  // register health check route
  registerHealthRoute(app, resolvedConfig);

  // register all config-driven routes under /api prefix (swagger excluded)
  await app.register(
    async app => {
      // Must run in preHandler: auth (route-level preValidation) has populated
      // request.user, and AJV validation has finished, so injected values are
      // neither resolved against an empty user nor stripped as unknown keys.
      app.addHook('preHandler', async request => {
        app.enforceSSP(request);
      });

      if (resolvedConfig.audit.enabled) {
        app.addHook('onResponse', async (request, reply) => {
          await app.logAudit(request, reply);
        });
      }

      registerRoutes(app, resolvedConfig);
    },
    {prefix: '/api'},
  );

  return {app, routes};
}
