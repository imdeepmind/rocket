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

import {buildEnabledAuth} from '@tests/helpers/auth-config';
import {attachMailbox, MailboxHandle} from '@tests/helpers/mailbox';

vi.unmock('better-sqlite3');

function extractOtp(text: string): string {
  const match = text.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error(`Expected 6-digit OTP in email body, got: ${text}`);
  }
  return match[1];
}

describe('OTP Password & Email-Change Auth Routes', () => {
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

  async function buildTestServer(options?: {
    otpExpiresIn?: string;
    withSwagger?: boolean;
  }): Promise<{app: FastifyInstance; mailbox: MailboxHandle}> {
    const dir = mkdtempSync(join(tmpdir(), 'ross-pw-email-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');

    const config = buildEnabledAuth(
      {
        delivery: 'both',
        providers: {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
            minPasswordLength: 8,
            maxPasswordLength: 128,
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

    const mailbox = attachMailbox(app);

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

  it('handles forgot/reset password OTP flow, wrong OTP, and expired OTP', async () => {
    vi.useFakeTimers({
      now: new Date('2026-01-01T00:00:00.000Z'),
      toFake: ['Date'],
    });

    const {app, mailbox} = await buildTestServer({otpExpiresIn: '60s'});

    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Reset User',
        email: 'reset@example.com',
        password: 'old-password-123',
      },
    });
    mailbox.clear();

    // Forgot password sends OTP
    const forgotRes = await app.inject({
      method: 'POST',
      url: '/api/auth/password/forgot',
      payload: {email: 'reset@example.com'},
    });
    expect(forgotRes.statusCode).toBe(200);
    expect(forgotRes.json().data.success).toBe(true);

    const otp = extractOtp(mailbox.last()!.body);

    // Wrong OTP fails with 400
    const wrongReset = await app.inject({
      method: 'POST',
      url: '/api/auth/password/reset',
      payload: {
        email: 'reset@example.com',
        otp: '000000',
        password: 'new-password-123',
      },
    });
    expect(wrongReset.statusCode).toBe(400);

    // Correct OTP resets password
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/auth/password/reset',
      payload: {
        email: 'reset@example.com',
        otp,
        password: 'new-password-123',
      },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().data.success).toBe(true);

    // Old password rejected, new password succeeds
    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'reset@example.com', password: 'old-password-123'},
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'reset@example.com', password: 'new-password-123'},
    });
    expect(newLogin.statusCode).toBe(200);

    // Expired OTP path
    mailbox.clear();
    await app.inject({
      method: 'POST',
      url: '/api/auth/password/forgot',
      payload: {email: 'reset@example.com'},
    });
    const expiredOtp = extractOtp(mailbox.last()!.body);
    vi.advanceTimersByTime(65_000);

    const expiredReset = await app.inject({
      method: 'POST',
      url: '/api/auth/password/reset',
      payload: {
        email: 'reset@example.com',
        otp: expiredOtp,
        password: 'another-password-123',
      },
    });
    expect(expiredReset.statusCode).toBe(400);

    // Error mapping on forgot route
    vi.spyOn(
      app.auth!.api,
      'requestPasswordResetEmailOTP',
    ).mockRejectedValueOnce(new Error('Reset failed'));
    const forgotErr = await app.inject({
      method: 'POST',
      url: '/api/auth/password/forgot',
      payload: {email: 'reset@example.com'},
    });
    expect(forgotErr.statusCode).toBe(500);
  });

  it('verifies password and revokes other sessions on password change', async () => {
    const {app} = await buildTestServer();

    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Pw User',
        email: 'pw@example.com',
        password: 'initial-password-123',
      },
    });

    // Two independent sessions
    const login1 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'pw@example.com', password: 'initial-password-123'},
    });
    const token1 = login1.json().data.token as string;

    const login2 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'pw@example.com', password: 'initial-password-123'},
    });
    const token2 = login2.json().data.token as string;

    // Unauthenticated verify & change rejected with 401
    const unauthVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/password/verify',
      payload: {password: 'initial-password-123'},
    });
    expect(unauthVerify.statusCode).toBe(401);

    const unauthChange = await app.inject({
      method: 'POST',
      url: '/api/auth/password/change',
      payload: {
        currentPassword: 'initial-password-123',
        newPassword: 'changed-password-123',
      },
    });
    expect(unauthChange.statusCode).toBe(401);

    // Verify password success & failure
    const verifyOk = await app.inject({
      method: 'POST',
      url: '/api/auth/password/verify',
      headers: {authorization: `Bearer ${token1}`},
      payload: {password: 'initial-password-123'},
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.json().data.status).toBe(true);

    const verifyBad = await app.inject({
      method: 'POST',
      url: '/api/auth/password/verify',
      headers: {authorization: `Bearer ${token1}`},
      payload: {password: 'wrong-password'},
    });
    expect(verifyBad.statusCode).toBe(400);

    // Change password without revoking other sessions
    const changeKeep = await app.inject({
      method: 'POST',
      url: '/api/auth/password/change',
      headers: {authorization: `Bearer ${token1}`},
      payload: {
        currentPassword: 'initial-password-123',
        newPassword: 'middle-password-123',
        revokeOtherSessions: false,
      },
    });
    expect(changeKeep.statusCode).toBe(200);
    expect(changeKeep.json().data.user.email).toBe('pw@example.com');

    // Change password with revokeOtherSessions: true invalidates session 2
    const changeRevoke = await app.inject({
      method: 'POST',
      url: '/api/auth/password/change',
      headers: {authorization: `Bearer ${token1}`},
      payload: {
        currentPassword: 'middle-password-123',
        newPassword: 'final-password-123',
        revokeOtherSessions: true,
      },
    });
    expect(changeRevoke.statusCode).toBe(200);
    const rotatedToken = (changeRevoke.json().data.token as string) || token1;

    const me1 = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${rotatedToken}`},
    });
    expect(me1.statusCode).toBe(200);

    const me2 = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${token2}`},
    });
    expect(me2.statusCode).toBe(401);
  });

  it('handles OTP email change request and confirm, wrong/expired OTP, and emailVerified', async () => {
    vi.useFakeTimers({
      now: new Date('2026-01-01T00:00:00.000Z'),
      toFake: ['Date'],
    });

    const {app, mailbox} = await buildTestServer({otpExpiresIn: '60s'});

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'Email User',
        email: 'old-email@example.com',
        password: 'password123',
      },
    });
    const token = reg.json().data.token as string;
    mailbox.clear();

    // Unauthenticated request & confirm rejected with 401
    const unauthReq = await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/request',
      payload: {newEmail: 'new-email@example.com'},
    });
    expect(unauthReq.statusCode).toBe(401);

    const unauthConfirm = await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/confirm',
      payload: {newEmail: 'new-email@example.com', otp: '123456'},
    });
    expect(unauthConfirm.statusCode).toBe(401);

    // Request email change OTP
    const reqRes = await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/request',
      headers: {authorization: `Bearer ${token}`},
      payload: {newEmail: 'new-email@example.com'},
    });
    expect(reqRes.statusCode).toBe(200);
    expect(reqRes.json().data.success).toBe(true);

    const otpMsg = mailbox.last()!;
    expect(otpMsg.email).toBe('new-email@example.com');
    const otp = extractOtp(otpMsg.body);

    // Wrong OTP fails
    const wrongConfirm = await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/confirm',
      headers: {authorization: `Bearer ${token}`},
      payload: {newEmail: 'new-email@example.com', otp: '000000'},
    });
    expect(wrongConfirm.statusCode).toBe(400);

    // Confirm email change
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/confirm',
      headers: {authorization: `Bearer ${token}`},
      payload: {newEmail: 'new-email@example.com', otp},
    });
    expect(confirmRes.statusCode).toBe(200);
    expect(confirmRes.json().data.success).toBe(true);

    // Verify new email & emailVerified via DB/login
    const loginNew = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'new-email@example.com', password: 'password123'},
    });
    expect(loginNew.statusCode).toBe(200);
    expect(loginNew.json().data.user.email).toBe('new-email@example.com');
    expect(loginNew.json().data.user.emailVerified).toBe(true);

    // Expired OTP on email change
    mailbox.clear();
    const newToken = loginNew.json().data.token as string;
    await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/request',
      headers: {authorization: `Bearer ${newToken}`},
      payload: {newEmail: 'third-email@example.com'},
    });
    const expiredOtp = extractOtp(mailbox.last()!.body);
    vi.advanceTimersByTime(65_000);

    const expiredConfirm = await app.inject({
      method: 'POST',
      url: '/api/auth/email/change/confirm',
      headers: {authorization: `Bearer ${newToken}`},
      payload: {newEmail: 'third-email@example.com', otp: expiredOtp},
    });
    expect(expiredConfirm.statusCode).toBe(400);
  });

  it('publishes OpenAPI schemas for all password and email-change routes', async () => {
    const {app} = await buildTestServer({withSwagger: true});
    const spec = app.swagger();

    expect(spec.paths?.['/api/auth/password/forgot']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/password/reset']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/password/change']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/password/verify']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/email/change/request']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/email/change/confirm']?.post).toBeDefined();

    expect(
      spec.paths?.['/api/auth/password/change']?.post?.security?.length,
    ).toBeGreaterThan(0);
    expect(
      spec.paths?.['/api/auth/email/change/confirm']?.post?.security?.length,
    ).toBeGreaterThan(0);
  });
});
