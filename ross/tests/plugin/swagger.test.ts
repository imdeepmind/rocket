import Fastify from 'fastify';
import {describe, expect, it} from 'vitest';

import swaggerPlugin from '@/plugin/swagger';

import {resolveConfig} from '@/lib/config/resolve';
import {generateJSONValidationSchema} from '@/lib/schema/body';

import {ResolvedAppConfig} from '@/interfaces/config';

const baseConfig: ResolvedAppConfig = resolveConfig(
  {
    application: {name: 'test', logLevel: 'error'},
    docs: {
      openapi: {
        enabled: true,
        path: '/docs',
        info: {
          title: 'Test API',
          description: 'Test description',
          version: '1.0.0',
        },
      },
    },
    infrastructure: {
      database: {engine: 'sqlite', connection: {url: ':memory:'}},
    },
    data: {models: {}},
  },
  {mode: 'dev'},
);

describe('Swagger Plugin', () => {
  it('should register swagger UI at the configured path', async () => {
    const app = Fastify();
    app.appConfig = structuredClone(baseConfig);
    await app.register(swaggerPlugin);
    await app.ready();

    const res = await app.inject({method: 'GET', url: '/docs'});
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('swagger');

    await app.close();
  });

  it('should serve OpenAPI spec with correct info', async () => {
    const app = Fastify();
    app.appConfig = structuredClone(baseConfig);
    await app.register(swaggerPlugin);
    await app.ready();

    const res = await app.inject({method: 'GET', url: '/docs/json'});
    expect(res.statusCode).toBe(200);
    const spec = JSON.parse(res.body);
    expect(spec.info.title).toBe('Test API');
    expect(spec.info.description).toBe('Test description');
    expect(spec.info.version).toBe('1.0.0');

    await app.close();
  });

  it('should include bearerAuth and cookieAuth security schemes when delivery is both', async () => {
    const app = Fastify();
    app.appConfig = structuredClone(baseConfig);
    app.appConfig.authentication = {
      enabled: true,
      secret: 'swagger-test-secret-must-be-32-chars!!',
      baseURL: 'https://auth.example.com',
      trustedOrigins: [],
      delivery: 'both',
      session: {
        expiresIn: '7d',
        updateAge: '1d',
        storeInDatabase: true,
        cookie: {
          secure: false,
          httpOnly: true,
          sameSite: 'lax',
        },
      },
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
          minPasswordLength: 8,
          maxPasswordLength: 128,
          otpExpiresIn: '5m',
        },
        social: {},
      },
      apiKey: {enabled: false},
      mfa: {enabled: false, otpPeriod: '5m'},
      rateLimit: {enabled: false, window: 60, max: 100},
    };
    await app.register(swaggerPlugin);
    await app.ready();

    const res = await app.inject({method: 'GET', url: '/docs/json'});
    expect(res.statusCode).toBe(200);
    const spec = JSON.parse(res.body);
    expect(spec.components.securitySchemes).toHaveProperty('bearerAuth');
    expect(spec.components.securitySchemes).toHaveProperty('cookieAuth');
    expect(spec.components.securitySchemes.bearerAuth).toEqual({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });

    await app.close();
  });

  it('should include apiKeyAuth security scheme when apiKey is enabled', async () => {
    const app = Fastify();
    app.appConfig = structuredClone(baseConfig);
    app.appConfig.authentication = {
      enabled: true,
      secret: 'swagger-test-secret-must-be-32-chars!!',
      baseURL: 'https://auth.example.com',
      trustedOrigins: [],
      delivery: 'cookie',
      session: {
        expiresIn: '7d',
        updateAge: '1d',
        storeInDatabase: true,
        cookie: {
          secure: false,
          httpOnly: true,
          sameSite: 'lax',
        },
      },
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
          minPasswordLength: 8,
          maxPasswordLength: 128,
          otpExpiresIn: '5m',
        },
        social: {},
      },
      apiKey: {enabled: true},
      mfa: {enabled: false, otpPeriod: '5m'},
      rateLimit: {enabled: false, window: 60, max: 100},
    };
    await app.register(swaggerPlugin);
    await app.ready();

    const res = await app.inject({method: 'GET', url: '/docs/json'});
    expect(res.statusCode).toBe(200);
    const spec = JSON.parse(res.body);
    expect(spec.components.securitySchemes).toHaveProperty('apiKeyAuth');
    expect(spec.components.securitySchemes.apiKeyAuth).toEqual({
      type: 'apiKey',
      name: 'x-api-key',
      in: 'header',
    });

    await app.close();
  });

  it('should not include security schemes when auth is not configured', async () => {
    const app = Fastify();
    app.appConfig = structuredClone(baseConfig);
    await app.register(swaggerPlugin);
    await app.ready();

    const res = await app.inject({method: 'GET', url: '/docs/json'});
    expect(res.statusCode).toBe(200);
    const spec = JSON.parse(res.body);
    expect(spec.components.securitySchemes).toBeUndefined();

    await app.close();
  });

  it('should exclude managed timestamp fields from POST request body schemas', async () => {
    const app = Fastify();
    app.appConfig = structuredClone(baseConfig);
    app.appConfig.data.models = {
      posts: {
        fields: {
          id: {type: 'integer', primaryKey: true},
          title: {type: 'string'},
          created_at: {type: 'datetime'},
          updated_at: {type: 'datetime'},
        },
      },
    } as unknown as ResolvedAppConfig['data']['models'];
    const bodySchema = generateJSONValidationSchema(
      app.appConfig.data.models.posts,
      {
        excludeTimestamps: true,
      },
    );
    await app.register(swaggerPlugin);
    app.post('/api/v1/posts/', {
      schema: {body: bodySchema, response: {201: {type: 'object'}}},
      handler: async () => ({statusCode: 201}),
    });
    await app.ready();

    const res = await app.inject({method: 'GET', url: '/docs/json'});
    expect(res.statusCode).toBe(200);
    const spec = JSON.parse(res.body);

    const specBody = JSON.stringify(spec.paths);
    // The POST route must be present in the spec...
    expect(specBody).toContain('posts');
    expect(specBody).toContain('title');
    // ...but managed timestamp fields must not leak into request schemas
    expect(specBody).not.toContain('created_at');
    expect(specBody).not.toContain('updated_at');

    await app.close();
  });
});
