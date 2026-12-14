import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {APIError} from 'better-auth/api';
import Fastify, {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {afterEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator/index';
import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';

import {resolveConfig} from '@/lib/config/resolve';
import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';

import {
  applyAuthHeaders,
  AUTH_OPENAPI_TAG,
  buildAuthPreValidation,
  buildAuthRouteSchema,
  mapAuthError,
  requireSession,
  resolveAuthRouteTarget,
  sendAuthError,
  sendAuthRedirect,
  toAuthHeaders,
} from '@/routes/auth/_shared';

import {ResolvedAppConfig} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';

vi.unmock('better-sqlite3');

function createMockReply() {
  const headers: Record<string, unknown> = {};
  let statusCode = 200;
  let sentBody: unknown;

  const reply = {
    header: vi.fn((key: string, value: unknown) => {
      headers[key.toLowerCase()] = value;
      return reply;
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return reply;
    }),
    send: vi.fn((body?: unknown) => {
      sentBody = body;
      return reply;
    }),
  } as unknown as FastifyReply;

  return {
    reply,
    getHeaders: () => headers,
    getStatus: () => statusCode,
    getBody: () => sentBody,
  };
}

describe('Auth Route Shared Helpers', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, {recursive: true, force: true});
    }
  });

  describe('toAuthHeaders', () => {
    it('converts Node request headers into Web Headers', () => {
      const headers = toAuthHeaders({
        headers: {
          authorization: 'Bearer token-123',
          cookie: 'better-auth.session_token=abc',
          'x-custom': ['a', 'b'],
        },
      } as unknown as FastifyRequest);

      expect(headers.get('authorization')).toBe('Bearer token-123');
      expect(headers.get('cookie')).toBe('better-auth.session_token=abc');
      expect(headers.get('x-custom')).toBe('a, b');
    });
  });

  describe('applyAuthHeaders', () => {
    it('forwards multiple set-cookie headers, set-auth-token, and location', () => {
      const mock = createMockReply();
      const headers = new Headers();
      headers.append('set-cookie', 'a=1; Path=/; HttpOnly');
      headers.append('set-cookie', 'b=2; Path=/; HttpOnly');
      headers.set('set-auth-token', 'jwt-or-session-token');
      headers.set('location', 'https://app.example.com/callback');
      headers.set('x-ignored', 'nope');

      applyAuthHeaders(mock.reply, headers);

      expect(mock.getHeaders()['set-cookie']).toEqual([
        'a=1; Path=/; HttpOnly',
        'b=2; Path=/; HttpOnly',
      ]);
      expect(mock.getHeaders()['set-auth-token']).toBe('jwt-or-session-token');
      expect(mock.getHeaders()['location']).toBe(
        'https://app.example.com/callback',
      );
      expect(mock.getHeaders()['x-ignored']).toBeUndefined();
    });

    it('falls back to headers.get("set-cookie") when getSetCookie is unavailable', () => {
      const mock = createMockReply();
      const fakeHeaders = {
        get: (name: string) =>
          name.toLowerCase() === 'set-cookie' ? 'single=1; Path=/' : null,
      } as unknown as Headers;

      applyAuthHeaders(mock.reply, fakeHeaders);

      expect(mock.getHeaders()['set-cookie']).toBe('single=1; Path=/');
    });

    it('does nothing when auth headers are absent', () => {
      const mock = createMockReply();
      applyAuthHeaders(mock.reply, new Headers());
      expect(mock.getHeaders()).toEqual({});
    });
  });

  describe('requireSession', () => {
    it('returns request.user when authenticate populates it', async () => {
      const user = {id: 'u-1', email: 'alice@example.com', role: 'admin'};
      const req = {
        authenticate: vi.fn(async () => {
          req.user = user;
        }),
        user: undefined as typeof user | undefined,
      } as unknown as FastifyRequest;

      const resolved = await requireSession(req);
      expect(req.authenticate).toHaveBeenCalledTimes(1);
      expect(resolved).toEqual(user);
    });

    it('throws 401 when request.user remains undefined after authenticate', async () => {
      const req = {
        authenticate: vi.fn(async () => {}),
        user: undefined,
      } as unknown as FastifyRequest;

      await expect(requireSession(req)).rejects.toMatchObject({
        statusCode: 401,
        message: 'Invalid or expired authentication token',
      });
    });
  });

  describe('mapAuthError & sendAuthError', () => {
    it('maps Better Auth APIError status and body.message', () => {
      const err = new APIError('UNAUTHORIZED', {
        message: 'Invalid email or password',
      });
      expect(mapAuthError(err)).toEqual({
        statusCode: 401,
        message: 'Invalid email or password',
      });
    });

    it('falls back to err.message and 500 for APIError without body.message or valid status', () => {
      const err = new APIError('OK', {message: ''});
      expect(mapAuthError(err)).toEqual({
        statusCode: 500,
        message: 'Authentication failed',
      });
      expect(mapAuthError(new APIError('BAD_REQUEST'))).toEqual({
        statusCode: 400,
        message: 'Authentication failed',
      });
    });

    it('maps generic Error with statusCode and defaults out-of-range status to 500', () => {
      const err403 = Object.assign(new Error('Forbidden'), {statusCode: 403});
      expect(mapAuthError(err403)).toEqual({
        statusCode: 403,
        message: 'Forbidden',
      });

      const errInvalid = Object.assign(new Error(''), {statusCode: 123});
      expect(mapAuthError(errInvalid)).toEqual({
        statusCode: 500,
        message: 'Authentication failed',
      });
    });

    it('maps non-Error values to 500 Authentication failed', () => {
      expect(mapAuthError('unexpected')).toEqual({
        statusCode: 500,
        message: 'Authentication failed',
      });
    });

    it('sends mapped error using fastify.buildResponse envelope', async () => {
      const app = Fastify();
      await app.register(responsePlugin);
      await app.ready();

      const mock = createMockReply();
      const err = new APIError('BAD_REQUEST', {
        message: 'Email already exists',
      });
      sendAuthError(app, mock.reply, err);

      expect(mock.getStatus()).toBe(400);
      expect(mock.getBody()).toEqual({
        code: 400,
        message: 'Email already exists',
        data: null,
      });

      await app.close();
    });
  });

  describe('sendAuthRedirect', () => {
    it('forwards set-cookie and redirects 302 to location header', () => {
      const mock = createMockReply();
      const headers = new Headers();
      headers.append('set-cookie', 'sess=xyz; Path=/');
      headers.set('location', 'https://app.example.com/dashboard');

      sendAuthRedirect(mock.reply, headers);

      expect(mock.getStatus()).toBe(302);
      expect(mock.getHeaders()['set-cookie']).toEqual(['sess=xyz; Path=/']);
      expect(mock.getHeaders()['location']).toBe(
        'https://app.example.com/dashboard',
      );
    });

    it('uses fallbackLocation when location header is absent', () => {
      const mock = createMockReply();
      sendAuthRedirect(mock.reply, new Headers(), '/after-login');

      expect(mock.getStatus()).toBe(302);
      expect(mock.getHeaders()['location']).toBe('/after-login');
    });

    it('defaults fallbackLocation to "/" when omitted', () => {
      const mock = createMockReply();
      sendAuthRedirect(mock.reply, new Headers());

      expect(mock.getStatus()).toBe(302);
      expect(mock.getHeaders()['location']).toBe('/');
    });
  });

  describe('buildAuthRouteSchema', () => {
    it('builds OpenAPI schema with Authentication tag, security schemes, and optional sections', () => {
      const config = resolveConfig(
        {
          application: {name: 'test', logLevel: 'error'},
          docs: {
            openapi: {
              enabled: true,
              path: '/docs',
              info: {title: 'Test', description: 'Test', version: '1.0.0'},
            },
          },
          infrastructure: {
            database: {engine: 'sqlite', connection: {url: ':memory:'}},
          },
          data: {models: {}},
          authentication: {
            ...betterAuthConfig,
            delivery: 'both',
            apiKey: {enabled: true},
          },
        },
        {mode: 'dev'},
      );

      const publicSchema = buildAuthRouteSchema(config, {
        summary: 'Sign in',
        description: 'Authenticate user',
        body: {type: 'object'},
        querystring: {type: 'object'},
        params: {type: 'object'},
        statusCodes: [200],
      });

      expect(publicSchema.tags).toEqual([AUTH_OPENAPI_TAG]);
      expect(publicSchema.summary).toBe('Sign in');
      expect(publicSchema.description).toBe('Authenticate user');
      expect(publicSchema.security).toEqual([]);
      expect(publicSchema.body).toEqual({type: 'object'});
      expect(publicSchema.querystring).toEqual({type: 'object'});
      expect(publicSchema.params).toEqual({type: 'object'});
      expect(
        (publicSchema.response as Record<number, unknown>)[401],
      ).toBeUndefined();

      const protectedSchema = buildAuthRouteSchema(config, {
        summary: 'Current user',
        requireAuth: true,
      });

      expect(protectedSchema.security).toEqual([
        {apiKeyAuth: []},
        {bearerAuth: []},
        {cookieAuth: []},
      ]);
      expect(
        (protectedSchema.response as Record<number, unknown>)[401],
      ).toBeDefined();
    });
  });

  describe('End-to-end throwaway route bridge', () => {
    it('bridges Fastify <-> Better Auth signUpEmail, cookies, set-auth-token, requireSession, and error envelope', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'ross-auth-shared-'));
      tempDirs.push(dir);
      const dbUrl = join(dir, 'auth.db');

      const appConfig = resolveConfig(
        {
          application: {name: 'test', logLevel: 'error'},
          docs: {
            openapi: {
              enabled: false,
              path: '/docs',
              info: {title: 'Test', description: 'Test', version: '1.0.0'},
            },
          },
          infrastructure: {
            database: {engine: 'sqlite', connection: {url: dbUrl}},
          },
          data: {models: {}},
          authentication: {
            ...betterAuthConfig,
            delivery: 'both',
          },
        },
        {mode: 'dev'},
      );

      await migrateDatabase(appConfig);

      const app = Fastify();
      app.appConfig = appConfig;
      registerErrorHandler(app);
      registerNotFoundHandler(app);
      await app.register(databasePlugin);
      await app.register(responsePlugin);
      await app.register(authPlugin);

      app.post(
        '/_probe/signup',
        {
          schema: buildAuthRouteSchema(appConfig, {
            summary: 'Probe signup',
            statusCodes: [200],
          }),
        },
        async (request, reply) => {
          try {
            const body = request.body as {
              name: string;
              email: string;
              password: string;
            };
            const response = await app.auth!.api.signUpEmail({
              headers: toAuthHeaders(request),
              body,
              asResponse: true,
            });
            applyAuthHeaders(reply, response.headers);
            const payload = await response.json();
            if (!response.ok) {
              return reply
                .status(response.status)
                .send(
                  app.buildResponse(
                    response.status,
                    (payload as {message?: string}).message ??
                      'Authentication failed',
                    null,
                  ),
                );
            }
            return app.buildResponse(200, 'Signed up', payload);
          } catch (err) {
            return sendAuthError(app, reply, err);
          }
        },
      );

      app.get(
        '/_probe/me',
        {
          schema: buildAuthRouteSchema(appConfig, {
            summary: 'Probe me',
            requireAuth: true,
          }),
        },
        async request => {
          const user = await requireSession(request);
          return app.buildResponse(200, 'OK', {user});
        },
      );

      await app.ready();

      const signupRes = await app.inject({
        method: 'POST',
        url: '/_probe/signup',
        payload: {
          name: 'Bob',
          email: 'bob@example.com',
          password: 'supersecretpassword',
        },
      });

      expect(signupRes.statusCode).toBe(200);
      expect(signupRes.headers['set-cookie']).toBeDefined();
      const setCookie = signupRes.headers['set-cookie'];
      const cookiePair = Array.isArray(setCookie)
        ? setCookie[0].split(';')[0]
        : String(setCookie).split(';')[0];

      const meRes = await app.inject({
        method: 'GET',
        url: '/_probe/me',
        headers: {cookie: cookiePair},
      });
      expect(meRes.statusCode).toBe(200);
      expect(meRes.json().data.user.email).toBe('bob@example.com');

      const unauthMeRes = await app.inject({
        method: 'GET',
        url: '/_probe/me',
      });
      expect(unauthMeRes.statusCode).toBe(401);
      expect(unauthMeRes.json().code).toBe(401);

      await app.close();
    });
  });

  describe('buildAuthPreValidation rateLimit', () => {
    it('enforces authentication.rateLimit via app.cache.increment and returns 429 when exceeded', async () => {
      const increment = vi
        .fn()
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(1);
      const mockApp = {
        cache: {increment},
        buildResponse: (code: number, message: string, data: unknown) => ({
          code,
          message,
          data,
        }),
      } as unknown as FastifyInstance;

      const cfg = {
        application: {},
        apiVariants: {},
        authentication: {
          enabled: true,
          secret: 'test-better-auth-secret-minimum-32-chars!!',
          rateLimit: {enabled: true, window: '1m', max: 1},
        },
        apis: {},
      } as unknown as ResolvedAppConfig;
      const {policy} = resolveAuthRouteTarget(cfg, 'login');

      const hook = buildAuthPreValidation(
        mockApp,
        cfg,
        policy,
        undefined,
        'login',
      );
      expect(hook).toBeDefined();

      const req = {ip: '127.0.0.1', url: '/api/auth/login'} as FastifyRequest;
      const mock1 = createMockReply();
      await hook!(req, mock1.reply);
      expect(increment).toHaveBeenCalledWith('auth-rl:127.0.0.1:login', 60);
      expect(mock1.getBody()).toBeUndefined();

      const mock2 = createMockReply();
      await hook!(req, mock2.reply);
      expect(mock2.getHeaders()['retry-after']).toBe(60);
      expect(mock2.getStatus()).toBe(429);
      expect(mock2.getBody()).toEqual({
        code: 429,
        message: 'Too many requests. Please try again later.',
        data: null,
      });

      // Fallback defaults when window/max/operation are omitted
      const defaultCfg = {
        application: {},
        apiVariants: {},
        authentication: {
          enabled: true,
          secret: 'test-better-auth-secret-minimum-32-chars!!',
          rateLimit: {enabled: true},
        },
        apis: {},
      } as unknown as ResolvedAppConfig;
      const defaultHook = buildAuthPreValidation(mockApp, defaultCfg, policy);
      const mock3 = createMockReply();
      await defaultHook!(req, mock3.reply);
      expect(increment).toHaveBeenLastCalledWith(
        'auth-rl:127.0.0.1:/api/auth/login',
        10,
      );
      expect(mock3.getBody()).toBeUndefined();
    });
  });
});
