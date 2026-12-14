import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import Fastify, {FastifyInstance} from 'fastify';
import {afterEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator/index';
import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';
import swaggerPlugin from '@/plugin/swagger';

import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';

import {registerAuthRoutes} from '@/routes/auth';

import {AuthDeliveryMode} from '@/interfaces/config';

import {
  buildEnabledAuth,
  buildResolvedConfig,
} from '@tests/helpers/auth-config';
import {attachMailbox, MailboxHandle} from '@tests/helpers/mailbox';

vi.unmock('better-sqlite3');

function extractOtp(text: string): string {
  const match = text.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error(`Expected 6-digit OTP in email body, got: ${text}`);
  }
  return match[1];
}

describe('Email/Password, OTP & Session Auth Routes', () => {
  const tempDirs: string[] = [];
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    vi.useRealTimers();
    while (apps.length > 0) {
      await apps.pop()!.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, {recursive: true, force: true});
    }
  });

  async function buildAuthTestServer(options?: {
    delivery?: AuthDeliveryMode;
    requireEmailVerification?: boolean;
    minPasswordLength?: number;
    maxPasswordLength?: number;
    otpExpiresIn?: string;
    emailAndPasswordEnabled?: boolean;
    authEnabled?: boolean;
    withSwagger?: boolean;
    withMailbox?: boolean;
  }): Promise<{app: FastifyInstance; mailbox?: MailboxHandle}> {
    const dir = mkdtempSync(join(tmpdir(), 'ross-auth-routes-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');

    const config =
      options?.authEnabled === false
        ? buildResolvedConfig(
            {enabled: false},
            {
              infrastructure: {
                database: {
                  engine: 'sqlite',
                  connection: {url: dbPath},
                },
              },
            },
          )
        : buildEnabledAuth(
            {
              delivery: options?.delivery ?? 'both',
              providers: {
                emailAndPassword: {
                  enabled: options?.emailAndPasswordEnabled ?? true,
                  requireEmailVerification:
                    options?.requireEmailVerification ?? true,
                  minPasswordLength: options?.minPasswordLength ?? 8,
                  maxPasswordLength: options?.maxPasswordLength ?? 128,
                  otpExpiresIn: options?.otpExpiresIn ?? '5m',
                },
              },
            },
            {
              infrastructure: {
                database: {
                  engine: 'sqlite',
                  connection: {url: dbPath},
                },
              },
              docs: {
                openapi: {
                  enabled: options?.withSwagger ?? false,
                  path: '/docs',
                },
              },
            },
          );

    await migrateDatabase(config);

    const app = Fastify({logger: false});
    apps.push(app);
    app.decorate('appConfig', config);

    let mailbox: MailboxHandle | undefined;
    if (options?.withMailbox !== false) {
      mailbox = attachMailbox(app);
    }

    await app.register(databasePlugin);
    await app.register(responsePlugin);
    await app.register(authPlugin);
    if (options?.withSwagger) {
      await app.register(swaggerPlugin);
    }
    registerErrorHandler(app);
    registerNotFoundHandler(app);

    await app.register(
      async scoped => {
        registerAuthRoutes(scoped, config);
      },
      {prefix: '/api'},
    );

    await app.ready();
    return {app, mailbox};
  }

  it('skips registering auth routes when authentication is disabled', async () => {
    const {app} = await buildAuthTestServer({authEnabled: false});
    const res = await app.inject({method: 'GET', url: '/api/auth/me'});
    expect(res.statusCode).toBe(404);
  });

  it('skips email/password routes when emailAndPassword provider is disabled', async () => {
    const {app} = await buildAuthTestServer({
      emailAndPasswordEnabled: false,
      delivery: 'both',
    });

    const registerRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Alice',
        email: 'alice@example.com',
        password: 'password123',
      },
    });
    expect(registerRes.statusCode).toBe(404);

    // Session routes remain registered
    const meRes = await app.inject({method: 'GET', url: '/api/auth/me'});
    expect(meRes.statusCode).toBe(401);
  });

  it('registers user, sends verification OTP via communicate.sendEmail, and verifies email', async () => {
    const {app, mailbox} = await buildAuthTestServer({
      requireEmailVerification: true,
      minPasswordLength: 10,
    });

    // Reject password shorter than minPasswordLength
    const shortPwRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Alice',
        email: 'alice@example.com',
        password: 'short',
      },
    });
    expect(shortPwRes.statusCode).toBe(400);
    expect(shortPwRes.json().code).toBe(400);

    // Successful registration
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Alice',
        email: 'alice@example.com',
        password: 'password1234',
      },
    });
    expect(regRes.statusCode).toBe(200);
    const regBody = regRes.json();
    expect(regBody.code).toBe(200);
    expect(regBody.data.user.email).toBe('alice@example.com');
    expect(regBody.data.user.emailVerified).toBe(false);
    expect(regBody.data.token).toBeNull();

    // OTP captured via communicate.sendEmail
    const sent = mailbox!.forRecipient('alice@example.com');
    expect(sent).toHaveLength(1);
    const otp = extractOtp(sent[0].body);

    // Login before verification is rejected with 403
    const unverifiedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'alice@example.com',
        password: 'password1234',
      },
    });
    expect(unverifiedLogin.statusCode).toBe(403);

    // Wrong OTP is rejected with 400
    const wrongOtpRes = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      payload: {
        email: 'alice@example.com',
        otp: '000000',
      },
    });
    expect(wrongOtpRes.statusCode).toBe(400);
    expect(wrongOtpRes.json().code).toBe(400);

    // Correct OTP verifies email
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      payload: {
        email: 'alice@example.com',
        otp,
      },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.status).toBe(true);
    expect(verifyRes.json().data.user.emailVerified).toBe(true);
  });

  it('rejects expired verification OTPs', async () => {
    vi.useFakeTimers({
      now: new Date('2026-01-01T00:00:00.000Z'),
      toFake: ['Date'],
    });

    const {app, mailbox} = await buildAuthTestServer({
      requireEmailVerification: true,
      otpExpiresIn: '60s',
    });

    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Bob',
        email: 'bob@example.com',
        password: 'password1234',
      },
    });
    expect(regRes.statusCode).toBe(200);

    // Resend verification OTP
    const resendRes = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email/send',
      payload: {email: 'bob@example.com'},
    });
    expect(resendRes.statusCode).toBe(200);
    expect(resendRes.json().data.success).toBe(true);

    const latestEmail = mailbox!.last()!;
    const otp = extractOtp(latestEmail.body);

    // Advance clock past 60s expiry
    vi.advanceTimersByTime(65_000);

    const expiredRes = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      payload: {
        email: 'bob@example.com',
        otp,
      },
    });
    expect(expiredRes.statusCode).toBe(400);
    expect(expiredRes.json().code).toBe(400);
  });

  it('handles cookie-only delivery without enabling bearer authentication', async () => {
    const {app} = await buildAuthTestServer({
      delivery: 'cookie',
      requireEmailVerification: false,
      withMailbox: false,
    });

    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Cookie User',
        email: 'cookie@example.com',
        password: 'password1234',
      },
    });
    expect(regRes.statusCode).toBe(200);
    const setCookie = regRes.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    const cookieHeader = Array.isArray(setCookie)
      ? setCookie[0].split(';')[0]
      : String(setCookie).split(';')[0];

    // Bearer token is ignored when delivery is 'cookie'
    const token = regRes.json().data.token;
    if (token) {
      const bearerMe = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: {authorization: `Bearer ${token}`},
      });
      expect(bearerMe.statusCode).toBe(401);
    }

    // Cookie works for /me and /logout
    const cookieMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {cookie: cookieHeader},
    });
    expect(cookieMe.statusCode).toBe(200);
    expect(cookieMe.json().data.user.email).toBe('cookie@example.com');

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: {cookie: cookieHeader},
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogoutMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {cookie: cookieHeader},
    });
    expect(afterLogoutMe.statusCode).toBe(401);
  });

  it('forwards twoFactorRedirect from signInEmail when present', async () => {
    const {app} = await buildAuthTestServer({
      requireEmailVerification: false,
      withMailbox: false,
    });

    const spy = vi.spyOn(app.auth!.api, 'signInEmail').mockResolvedValueOnce({
      headers: new Headers(),
      response: {
        twoFactorRedirect: true,
        redirect: false,
      },
    } as never);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'mfa@example.com',
        password: 'password1234',
      },
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().data).toEqual({
      redirect: false,
      twoFactorRedirect: true,
    });
  });

  it('publishes OpenAPI schemas for all auth routes', async () => {
    const {app} = await buildAuthTestServer({withSwagger: true});
    const spec = app.swagger();

    expect(spec.paths?.['/api/auth/register']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/login']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/verify-email/send']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/verify-email']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/me']?.get).toBeDefined();
    expect(spec.paths?.['/api/auth/logout']?.post).toBeDefined();

    const meSecurity = spec.paths?.['/api/auth/me']?.get?.security;
    expect(meSecurity).toBeDefined();
    expect(meSecurity!.length).toBeGreaterThan(0);
  });

  it('handles unauthenticated logout, missing communicate on OTP send, verify-email/send errors, and missing app.auth', async () => {
    const {app} = await buildAuthTestServer({
      requireEmailVerification: false,
      withMailbox: false,
    });

    // Unauthenticated logout returns 401
    const unauthLogout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
    });
    expect(unauthLogout.statusCode).toBe(401);

    // Register user and trigger sendVerificationOTP without communicate decorator
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'No Mail',
        email: 'nomail@example.com',
        password: 'password1234',
      },
    });
    expect(regRes.statusCode).toBe(200);

    const sendRes = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email/send',
      payload: {email: 'nomail@example.com'},
    });
    expect(sendRes.statusCode).toBe(200);

    // verify-email/send error mapping
    vi.spyOn(app.auth!.api, 'sendVerificationOTP').mockRejectedValueOnce(
      new Error('OTP send failed'),
    );
    const sendErrRes = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email/send',
      payload: {email: 'nomail@example.com'},
    });
    expect(sendErrRes.statusCode).toBe(500);

    // Missing app.auth returns 500 from requireAuthInstance
    (app as unknown as {auth: unknown}).auth = null;
    const missingAuthRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'No Auth',
        email: 'noauth@example.com',
        password: 'password1234',
      },
    });
    expect(missingAuthRes.statusCode).toBe(500);
  });
});
