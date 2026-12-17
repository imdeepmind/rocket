import Fastify from 'fastify';
import authPlugin from './plugin/auth.js';
import cachePlugin from './plugin/cache.js';
import communicatePlugin from './plugin/communicate.js';
import corsPlugin from './plugin/cors.js';
import dbPlugin from './plugin/database.js';
import rateLimitPlugin from './plugin/rate-limit.js';
import responsePlugin from './plugin/response.js';
import sspPlugin from './plugin/ssp.js';
import swaggerPlugin from './plugin/swagger.js';
import webhookPlugin from './plugin/webhook.js';
import { registerErrorHandler, registerNotFoundHandler, } from './lib/server/error-handler.js';
import { registerRoutes } from './routes/index.js';
import { registerHealthRoute } from './routes/health.js';
export async function startServer(resolvedConfig) {
    const routes = [];
    const app = Fastify({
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
            apiIdentifier: routeOptions.config
                ?.apiIdentifier,
        });
    });
    // config-driven DB
    await app.register(dbPlugin);
    // config-driven cache (Redis or NodeCache)
    await app.register(cachePlugin);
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
    // register swagger
    if (resolvedConfig.docs.openapi.enabled) {
        await app.register(swaggerPlugin);
    }
    // register health check route
    registerHealthRoute(app, resolvedConfig);
    // register all config-driven routes under /api prefix (swagger excluded)
    await app.register(async (app) => {
        // Must run in preHandler: auth (route-level preValidation) has populated
        // request.user, and AJV validation has finished, so injected values are
        // neither resolved against an empty user nor stripped as unknown keys.
        app.addHook('preHandler', async (request) => {
            app.enforceSSP(request);
        });
        registerRoutes(app, resolvedConfig);
    }, { prefix: '/api' });
    return { app, routes };
}
//# sourceMappingURL=server.js.map