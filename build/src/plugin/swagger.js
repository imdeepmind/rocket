import swagger from '@fastify/swagger';
import swaggerUI from '@fastify/swagger-ui';
import fp from 'fastify-plugin';
export default fp(async (fastify) => {
    const { docs: docsConfig, authentication } = fastify.appConfig;
    const swaggerConfig = docsConfig.openapi;
    const components = {};
    if (authentication.enabled) {
        const securitySchemes = {};
        if (authentication.apiKey?.enabled) {
            securitySchemes.apiKeyAuth = {
                type: 'apiKey',
                name: 'x-api-key',
                in: 'header',
            };
        }
        const delivery = authentication.delivery ?? 'cookie';
        if (delivery !== 'cookie') {
            securitySchemes.bearerAuth = {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
            };
        }
        if (delivery !== 'bearer') {
            securitySchemes.cookieAuth = {
                type: 'apiKey',
                name: `${authentication.session?.cookie?.prefix ?? 'better-auth'}.session_token`,
                in: 'cookie',
            };
        }
        components['securitySchemes'] = securitySchemes;
    }
    await fastify.register(swagger, {
        openapi: {
            info: swaggerConfig.info,
            components,
        },
    });
    await fastify.register(swaggerUI, {
        routePrefix: swaggerConfig.path,
        uiConfig: {
            docExpansion: 'list',
            deepLinking: false,
        },
    });
}, {
    name: 'swagger-plugin',
});
//# sourceMappingURL=swagger.js.map