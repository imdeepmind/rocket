import {createHmac} from 'node:crypto';

import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {attachMailbox} from '@tests/helpers/mailbox';

import {createE2EServer, E2EServer} from './helpers/server';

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

function generateTotpFromUri(totpURI: string): string {
  const url = new URL(totpURI);
  const secret = url.searchParams.get('secret')!;
  const period = Number(url.searchParams.get('period') ?? '30');
  const digits = Number(url.searchParams.get('digits') ?? '6');
  const counter = Math.floor(Date.now() / 1000 / period);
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

function buildConfig(dbFile: string): AppConfigInput {
  return {
    application: {
      name: 'Rocket E2E - MFA',
      baseURL: 'http://localhost:3000',
      logLevel: 'silent',
    },
    infrastructure: {
      database: {
        engine: 'sqlite',
        connection: {url: dbFile},
      },
    },
    integrations: {
      email: {
        provider: 'sendgrid',
        config: {
          apiKey: 'SG.e2e-test-key',
          fromEmail: 'noreply@example.com',
        },
      },
    },
    authentication: {
      enabled: true,
      secret: 'e2e-mfa-better-auth-secret-at-least-32-chars!!',
      delivery: 'both',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
        },
      },
      mfa: {
        enabled: true,
        otpPeriod: '5m',
        issuer: 'Rocket E2E',
      },
    },
    data: {
      models: {
        items: {
          fields: {
            id: {
              type: 'integer',
              primaryKey: true,
              autoIncrement: true,
              nullable: false,
            },
            title: {type: 'string', nullable: false},
          },
        },
      },
    },
  };
}

test.describe('Two-Factor Authentication (MFA) E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('enables MFA, verifies TOTP, logs in via twoFactorRedirect + OTP, uses backup code, and disables MFA', async () => {
    server = await createE2EServer(buildConfig('./e2e/.data/test-mfa-e2e.db'));
    const mailbox = attachMailbox(server.app);

    // 1. Register
    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'MFA E2E',
        email: 'mfa-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);
    const token = (await reg.json()).data.token as string;

    // 2. Enable MFA + verify TOTP
    const enableRes = await server.request.post('/api/auth/mfa/enable', {
      headers: {authorization: `Bearer ${token}`},
      data: {password: 'password123'},
    });
    expect(enableRes.status()).toBe(200);
    const {totpURI, backupCodes} = (await enableRes.json()).data as {
      totpURI: string;
      backupCodes: string[];
    };

    const verifyTotp = await server.request.post('/api/auth/mfa/totp/verify', {
      headers: {authorization: `Bearer ${token}`},
      data: {code: generateTotpFromUri(totpURI)},
    });
    expect(verifyTotp.status()).toBe(200);

    // 3. Login triggers twoFactorRedirect -> send OTP -> verify OTP -> /auth/me
    const login1 = await server.request.post('/api/auth/login', {
      data: {email: 'mfa-e2e@example.com', password: 'password123'},
    });
    expect(login1.status()).toBe(200);
    expect((await login1.json()).data.twoFactorRedirect).toBe(true);

    mailbox.clear();
    const sendOtp = await server.request.post('/api/auth/mfa/otp/send', {
      data: {},
    });
    expect(sendOtp.status()).toBe(200);
    const otpCode = extractOtp(mailbox.last()!.body);

    const verifyOtp = await server.request.post('/api/auth/mfa/otp/verify', {
      data: {code: otpCode},
    });
    expect(verifyOtp.status()).toBe(200);

    const meRes = await server.request.get('/api/auth/me');
    expect(meRes.status()).toBe(200);
    expect((await meRes.json()).data.user.email).toBe('mfa-e2e@example.com');

    // 4. Logout, login with backup code (single-use), then disable MFA
    await server.request.post('/api/auth/logout', {data: {}});

    const login2 = await server.request.post('/api/auth/login', {
      data: {email: 'mfa-e2e@example.com', password: 'password123'},
    });
    expect((await login2.json()).data.twoFactorRedirect).toBe(true);

    const verifyBackup = await server.request.post(
      '/api/auth/mfa/backup-codes/verify',
      {
        data: {code: backupCodes[0]},
      },
    );
    expect(verifyBackup.status()).toBe(200);

    const disableRes = await server.request.post('/api/auth/mfa/disable', {
      data: {password: 'password123'},
    });
    expect(disableRes.status()).toBe(200);
    expect((await disableRes.json()).data.status).toBe(true);
  });

  test('supports totp/uri, backup-codes/generate, TOTP login, single-use backup codes, pre-2FA gating, and post-disable login', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-mfa-full-e2e.db'),
    );

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'MFA Full E2E',
        email: 'mfa-full-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);

    // Wrong password on mfa/enable rejected
    const badEnable = await server.request.post('/api/auth/mfa/enable', {
      data: {password: 'wrong-password'},
    });
    expect(badEnable.status()).toBe(400);

    // Enable MFA, reject bad TOTP, then verify valid TOTP
    const enableRes = await server.request.post('/api/auth/mfa/enable', {
      data: {password: 'password123'},
    });
    expect(enableRes.status()).toBe(200);
    const {totpURI, backupCodes} = (await enableRes.json()).data as {
      totpURI: string;
      backupCodes: string[];
    };

    const badTotpSetup = await server.request.post(
      '/api/auth/mfa/totp/verify',
      {
        data: {code: '000000'},
      },
    );
    expect([400, 401]).toContain(badTotpSetup.status());

    const okTotpSetup = await server.request.post('/api/auth/mfa/totp/verify', {
      data: {code: generateTotpFromUri(totpURI)},
    });
    expect(okTotpSetup.status()).toBe(200);

    // Retrieve TOTP URI (reject wrong password, succeed with valid password)
    const badUri = await server.request.post('/api/auth/mfa/totp/uri', {
      data: {password: 'wrong-password'},
    });
    expect(badUri.status()).toBe(400);

    const okUri = await server.request.post('/api/auth/mfa/totp/uri', {
      data: {password: 'password123'},
    });
    expect(okUri.status()).toBe(200);
    const fetchedUri = (await okUri.json()).data.totpURI as string;
    expect(fetchedUri.startsWith('otpauth://totp/')).toBe(true);

    // Regenerate backup codes (invalidates old codes)
    const regenRes = await server.request.post(
      '/api/auth/mfa/backup-codes/generate',
      {
        data: {password: 'password123'},
      },
    );
    expect(regenRes.status()).toBe(200);
    const newBackupCodes = (await regenRes.json()).data.backupCodes as string[];
    expect(newBackupCodes.length).toBeGreaterThan(0);

    // Logout -> login -> pre-2FA /me returns 401 -> complete login with TOTP
    await server.request.post('/api/auth/logout', {data: {}});
    const loginTotp = await server.request.post('/api/auth/login', {
      data: {email: 'mfa-full-e2e@example.com', password: 'password123'},
    });
    expect(loginTotp.status()).toBe(200);
    expect((await loginTotp.json()).data.twoFactorRedirect).toBe(true);

    expect((await server.request.get('/api/auth/me')).status()).toBe(401);

    const badTotpLogin = await server.request.post(
      '/api/auth/mfa/totp/verify',
      {
        data: {code: '000000'},
      },
    );
    expect([400, 401]).toContain(badTotpLogin.status());

    const okTotpLogin = await server.request.post('/api/auth/mfa/totp/verify', {
      data: {code: generateTotpFromUri(fetchedUri)},
    });
    expect(okTotpLogin.status()).toBe(200);
    expect((await server.request.get('/api/auth/me')).status()).toBe(200);

    // Old backup code rejected; new backup code works once and cannot be reused
    await server.request.post('/api/auth/logout', {data: {}});
    await server.request.post('/api/auth/login', {
      data: {email: 'mfa-full-e2e@example.com', password: 'password123'},
    });

    const oldBackupRes = await server.request.post(
      '/api/auth/mfa/backup-codes/verify',
      {
        data: {code: backupCodes[0]},
      },
    );
    expect([400, 401]).toContain(oldBackupRes.status());

    const newBackup1 = await server.request.post(
      '/api/auth/mfa/backup-codes/verify',
      {
        data: {code: newBackupCodes[0]},
      },
    );
    expect(newBackup1.status()).toBe(200);

    // Reusing newBackupCodes[0] on next login must fail
    await server.request.post('/api/auth/logout', {data: {}});
    await server.request.post('/api/auth/login', {
      data: {email: 'mfa-full-e2e@example.com', password: 'password123'},
    });

    const reuseBackup = await server.request.post(
      '/api/auth/mfa/backup-codes/verify',
      {
        data: {code: newBackupCodes[0]},
      },
    );
    expect([400, 401]).toContain(reuseBackup.status());

    const newBackup2 = await server.request.post(
      '/api/auth/mfa/backup-codes/verify',
      {
        data: {code: newBackupCodes[1]},
      },
    );
    expect(newBackup2.status()).toBe(200);

    // Wrong password on mfa/disable rejected; valid password disables MFA -> direct login works
    const badDisable = await server.request.post('/api/auth/mfa/disable', {
      data: {password: 'wrong-password'},
    });
    expect(badDisable.status()).toBe(400);

    const okDisable = await server.request.post('/api/auth/mfa/disable', {
      data: {password: 'password123'},
    });
    expect(okDisable.status()).toBe(200);

    await server.request.post('/api/auth/logout', {data: {}});
    const directLogin = await server.request.post('/api/auth/login', {
      data: {email: 'mfa-full-e2e@example.com', password: 'password123'},
    });
    expect(directLogin.status()).toBe(200);
    const directBody = (await directLogin.json()).data as {
      twoFactorRedirect?: boolean;
      user?: {email: string};
    };
    expect(directBody.twoFactorRedirect).toBeFalsy();
    expect(directBody.user?.email).toBe('mfa-full-e2e@example.com');
  });
});
