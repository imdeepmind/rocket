import {createHmac} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {eq} from 'drizzle-orm';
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

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) {
      continue;
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpFromUri(
  totpURI: string,
  timestampMs = Date.now(),
): string {
  const url = new URL(totpURI);
  const secret = url.searchParams.get('secret');
  if (!secret) {
    throw new Error(`Missing secret in totpURI: ${totpURI}`);
  }
  const period = Number(url.searchParams.get('period') ?? '30');
  const digits = Number(url.searchParams.get('digits') ?? '6');
  const counter = Math.floor(timestampMs / 1000 / period);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);

  const key = decodeBase32(secret);
  const hmac = createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 10 ** digits).padStart(digits, '0');
}

function extractOtp(text: string): string {
  const match = text.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error(`Expected 6-digit OTP in email body, got: ${text}`);
  }
  return match[1];
}

function extractCookies(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    return '';
  }
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  return list.map(entry => entry.split(';')[0]).join('; ');
}

describe('Two-Factor Authentication (MFA) Routes', () => {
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
    mfaEnabled?: boolean;
    withSwagger?: boolean;
  }): Promise<{app: FastifyInstance; mailbox: MailboxHandle}> {
    const dir = mkdtempSync(join(tmpdir(), 'ross-mfa-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');
    const mfaEnabled = options?.mfaEnabled ?? true;

    const config = buildEnabledAuth(
      {
        delivery: 'both',
        providers: {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
          },
        },
        mfa: {
          enabled: mfaEnabled,
          otpPeriod: '5m',
          issuer: 'ROSS Test MFA',
        },
      },
      {
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbPath},
          },
        },
        ...(mfaEnabled
          ? {
              integrations: {
                email: {
                  provider: 'sendgrid',
                  config: {
                    apiKey: 'SG.test-key',
                    fromEmail: 'noreply@example.com',
                  },
                },
              },
            }
          : {}),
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

  it('injects twoFactors table and user.twoFactorEnabled when mfa.enabled, and skips routes when disabled', async () => {
    const enabled = await buildTestServer({mfaEnabled: true});
    expect(enabled.app.db.tables).toHaveProperty('twoFactors');
    expect(enabled.app.appConfig.data.models.users.fields).toHaveProperty(
      'twoFactorEnabled',
    );

    const disabled = await buildTestServer({mfaEnabled: false});
    const res = await disabled.app.inject({
      method: 'POST',
      url: '/api/auth/mfa/enable',
      payload: {password: 'password123'},
    });
    expect(res.statusCode).toBe(404);
  });

  it('enforces auth and challenge cookies across MFA endpoints', async () => {
    const {app} = await buildTestServer();

    for (const [url, payload] of [
      ['/api/auth/mfa/enable', {password: 'password123'}],
      ['/api/auth/mfa/disable', {password: 'password123'}],
      ['/api/auth/mfa/totp/uri', {password: 'password123'}],
      ['/api/auth/mfa/backup-codes/generate', {password: 'password123'}],
    ] as const) {
      const res = await app.inject({method: 'POST', url, payload});
      expect(res.statusCode).toBe(401);
    }

    for (const [url, payload] of [
      ['/api/auth/mfa/otp/send', {trustDevice: false}],
      ['/api/auth/mfa/otp/verify', {code: '123456'}],
      ['/api/auth/mfa/totp/verify', {code: '123456'}],
      ['/api/auth/mfa/backup-codes/verify', {code: 'abc'}],
    ] as const) {
      const res = await app.inject({
        method: 'POST',
        url,
        ...(payload ? {payload} : {}),
      });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
    }
  });

  it('completes enable -> TOTP URI -> TOTP verify (with drift), login twoFactorRedirect -> OTP send/verify, backup-code single-use, and disable', async () => {
    vi.useFakeTimers({
      now: new Date('2026-01-01T00:01:15.000Z'),
      toFake: ['Date'],
    });

    const {app, mailbox} = await buildTestServer();

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: 'MFA User',
        email: 'mfa@example.com',
        password: 'password123',
      },
    });
    const userId = reg.json().data.user.id as string;
    const token = reg.json().data.token as string;

    // 1. Enable MFA
    const enableRes = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/enable',
      headers: {authorization: `Bearer ${token}`},
      payload: {password: 'password123'},
    });
    expect(enableRes.statusCode).toBe(200);
    const {totpURI} = enableRes.json().data as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(totpURI).toContain('otpauth://totp/');

    // 2. Get TOTP URI
    const uriRes = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/totp/uri',
      headers: {authorization: `Bearer ${token}`},
      payload: {password: 'password123'},
    });
    expect(uriRes.statusCode).toBe(200);
    expect(new URL(uriRes.json().data.totpURI).searchParams.get('secret')).toBe(
      new URL(totpURI).searchParams.get('secret'),
    );

    // 3. Verify TOTP with 1-step (30s) clock drift to activate 2FA
    const driftedCode = generateTotpFromUri(totpURI, Date.now() - 30_000);
    const verifyTotpRes = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/totp/verify',
      headers: {authorization: `Bearer ${token}`},
      payload: {code: driftedCode},
    });
    expect(verifyTotpRes.statusCode).toBe(200);

    // 4. Login returns twoFactorRedirect: true + two_factor cookie
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'mfa@example.com', password: 'password123'},
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().data.twoFactorRedirect).toBe(true);
    const twoFactorCookie = extractCookies(loginRes.headers['set-cookie']);
    expect(twoFactorCookie).toContain('two_factor');

    // 5. Send 2FA email OTP via communicate.sendEmail
    mailbox.clear();
    const sendOtpRes = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/otp/send',
      headers: {cookie: twoFactorCookie},
    });
    expect(sendOtpRes.statusCode).toBe(200);
    expect(sendOtpRes.json().data.status).toBe(true);

    const otpMsg = mailbox.last()!;
    expect(otpMsg.email).toBe('mfa@example.com');
    const otpCode = extractOtp(otpMsg.body);

    // Wrong OTP fails
    const badOtpVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/otp/verify',
      headers: {cookie: twoFactorCookie},
      payload: {code: '000000'},
    });
    expect(badOtpVerify.statusCode).toBe(401);

    // Correct OTP issues session
    const okOtpVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/otp/verify',
      headers: {cookie: twoFactorCookie},
      payload: {code: otpCode},
    });
    expect(okOtpVerify.statusCode).toBe(200);
    const mfaSessionToken = okOtpVerify.json().data.token as string;
    expect(mfaSessionToken).toBeTruthy();

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {authorization: `Bearer ${mfaSessionToken}`},
    });
    expect(meRes.statusCode).toBe(200);

    // 6. Generate fresh backup codes and verify single-use enforcement
    const genBackup = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/backup-codes/generate',
      headers: {authorization: `Bearer ${mfaSessionToken}`},
      payload: {password: 'password123'},
    });
    expect(genBackup.statusCode).toBe(200);
    const freshCodes = genBackup.json().data.backupCodes as string[];
    expect(freshCodes.length).toBeGreaterThan(0);

    const loginForBackup = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'mfa@example.com', password: 'password123'},
    });
    const backupChallengeCookie = extractCookies(
      loginForBackup.headers['set-cookie'],
    );

    const useBackup = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/backup-codes/verify',
      headers: {cookie: backupChallengeCookie},
      payload: {code: freshCodes[0]},
    });
    expect(useBackup.statusCode).toBe(200);
    expect(useBackup.json().data.token).toBeTruthy();

    // Reusing the same backup code on a fresh login challenge must fail
    const loginForReuse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {email: 'mfa@example.com', password: 'password123'},
    });
    const reuseChallengeCookie = extractCookies(
      loginForReuse.headers['set-cookie'],
    );
    const reuseBackup = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/backup-codes/verify',
      headers: {cookie: reuseChallengeCookie},
      payload: {code: freshCodes[0]},
    });
    expect(reuseBackup.statusCode).toBe(401);

    // 7. Disable MFA clears the twoFactors row
    const disableRes = await app.inject({
      method: 'POST',
      url: '/api/auth/mfa/disable',
      headers: {authorization: `Bearer ${mfaSessionToken}`},
      payload: {password: 'password123'},
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().data.status).toBe(true);

    const db = app.db.builder as {
      select: () => {
        from: (t: unknown) => {
          where: (c: unknown) => Promise<unknown[]>;
        };
      };
    };
    const {twoFactors} = app.db.tables as Record<string, never>;
    const remaining = await db
      .select()
      .from(twoFactors)
      .where(eq(twoFactors['userId'], userId));
    expect(remaining).toHaveLength(0);
  });

  it('publishes OpenAPI schemas for all MFA routes', async () => {
    const {app} = await buildTestServer({withSwagger: true});
    const spec = app.swagger();

    expect(spec.paths?.['/api/auth/mfa/enable']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/mfa/disable']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/mfa/otp/send']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/mfa/otp/verify']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/mfa/totp/uri']?.post).toBeDefined();
    expect(spec.paths?.['/api/auth/mfa/totp/verify']?.post).toBeDefined();
    expect(
      spec.paths?.['/api/auth/mfa/backup-codes/generate']?.post,
    ).toBeDefined();
    expect(
      spec.paths?.['/api/auth/mfa/backup-codes/verify']?.post,
    ).toBeDefined();
  });
});
