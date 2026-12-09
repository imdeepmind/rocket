import {expect, test} from '@playwright/test';

import {AppConfigInput, AuthDeliveryMode} from '@/interfaces/config';

import {attachMailbox} from '@tests/helpers/mailbox';

import {createE2EServer, E2EServer} from './helpers/server';

function extractOtp(text: string): string {
  const match = text.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error(`Expected 6-digit OTP in email body, got: ${text}`);
  }
  return match[1];
}

function buildEmailOtpConfig(
  delivery: AuthDeliveryMode,
  dbFile: string,
): AppConfigInput {
  return {
    application: {
      name: `Rocket E2E - ${delivery} Auth`,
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
      secret: 'e2e-email-otp-better-auth-secret-at-least-32-chars!',
      delivery,
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: true,
          minPasswordLength: 8,
          maxPasswordLength: 128,
          otpExpiresIn: '5m',
        },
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

test.describe('Email/Password, OTP & Session E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('signup -> OTP -> verify -> login -> me -> logout in cookie mode', async () => {
    server = await createE2EServer(
      buildEmailOtpConfig('cookie', './e2e/.data/test-email-cookie.db'),
    );
    const mailbox = attachMailbox(server.app);

    // 1. Register
    const registerRes = await server.request.post('/api/auth/register', {
      data: {
        name: 'Cookie E2E',
        email: 'cookie-e2e@example.com',
        password: 'password123',
      },
    });
    expect(registerRes.status()).toBe(200);

    // 2. Capture OTP via communicate.sendEmail
    const emailMsg = mailbox.last();
    expect(emailMsg?.email).toBe('cookie-e2e@example.com');
    const otp = extractOtp(emailMsg!.body);

    // 3. Verify email with OTP
    const verifyRes = await server.request.post('/api/auth/verify-email', {
      data: {
        email: 'cookie-e2e@example.com',
        otp,
      },
    });
    expect(verifyRes.status()).toBe(200);
    expect((await verifyRes.json()).data.status).toBe(true);

    // 4. Login (Playwright APIRequestContext stores Set-Cookie automatically)
    const loginRes = await server.request.post('/api/auth/login', {
      data: {
        email: 'cookie-e2e@example.com',
        password: 'password123',
      },
    });
    expect(loginRes.status()).toBe(200);
    expect(loginRes.headers()['set-cookie']).toBeTruthy();

    // 5. Read session via /me
    const meRes = await server.request.get('/api/auth/me');
    expect(meRes.status()).toBe(200);
    expect((await meRes.json()).data.user.email).toBe('cookie-e2e@example.com');

    // 6. Logout
    const logoutRes = await server.request.post('/api/auth/logout', {data: {}});
    expect(logoutRes.status()).toBe(200);
    expect((await logoutRes.json()).data.success).toBe(true);

    // 7. Session invalidated
    const postLogoutMe = await server.request.get('/api/auth/me');
    expect(postLogoutMe.status()).toBe(401);
  });

  test('signup -> OTP -> verify -> login -> me -> logout in bearer mode', async () => {
    server = await createE2EServer(
      buildEmailOtpConfig('bearer', './e2e/.data/test-email-bearer.db'),
    );
    const mailbox = attachMailbox(server.app);

    // 1. Register
    const registerRes = await server.request.post('/api/auth/register', {
      data: {
        name: 'Bearer E2E',
        email: 'bearer-e2e@example.com',
        password: 'password123',
      },
    });
    expect(registerRes.status()).toBe(200);

    // 2. Capture OTP via communicate.sendEmail
    const emailMsg = mailbox.last();
    expect(emailMsg?.email).toBe('bearer-e2e@example.com');
    const otp = extractOtp(emailMsg!.body);

    // 3. Verify email with OTP
    const verifyRes = await server.request.post('/api/auth/verify-email', {
      data: {
        email: 'bearer-e2e@example.com',
        otp,
      },
    });
    expect(verifyRes.status()).toBe(200);

    // 4. Login and extract bearer token
    const loginRes = await server.request.post('/api/auth/login', {
      data: {
        email: 'bearer-e2e@example.com',
        password: 'password123',
      },
    });
    expect(loginRes.status()).toBe(200);
    const token = (await loginRes.json()).data.token as string;
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThan(0);

    // 5. Read session via /me using Bearer header
    const meRes = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token}`},
    });
    expect(meRes.status()).toBe(200);
    expect((await meRes.json()).data.user.email).toBe('bearer-e2e@example.com');

    // 6. Logout using Bearer header
    const logoutRes = await server.request.post('/api/auth/logout', {
      headers: {authorization: `Bearer ${token}`},
      data: {},
    });
    expect(logoutRes.status()).toBe(200);
    expect((await logoutRes.json()).data.success).toBe(true);

    // 7. Bearer token is invalidated
    const postLogoutMe = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token}`},
    });
    expect(postLogoutMe.status()).toBe(401);
  });

  test('blocks unverified login, supports resending verification OTP, and rejects invalid OTP', async () => {
    server = await createE2EServer(
      buildEmailOtpConfig('both', './e2e/.data/test-email-resend.db'),
    );
    const mailbox = attachMailbox(server.app);

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'Resend E2E',
        email: 'resend-e2e@example.com',
        password: 'password123',
      },
    });
    expect(reg.status()).toBe(200);

    // Unverified login blocked when requireEmailVerification is true
    const unverifiedLogin = await server.request.post('/api/auth/login', {
      data: {email: 'resend-e2e@example.com', password: 'password123'},
    });
    expect(unverifiedLogin.status()).toBe(403);

    // Wrong OTP rejected
    const badVerify = await server.request.post('/api/auth/verify-email', {
      data: {email: 'resend-e2e@example.com', otp: '000000'},
    });
    expect(badVerify.status()).toBe(400);

    // Resend verification OTP -> verify -> login succeeds
    mailbox.clear();
    const resendRes = await server.request.post('/api/auth/verify-email/send', {
      data: {email: 'resend-e2e@example.com'},
    });
    expect(resendRes.status()).toBe(200);
    const resentOtp = extractOtp(mailbox.last()!.body);

    const verifyRes = await server.request.post('/api/auth/verify-email', {
      data: {email: 'resend-e2e@example.com', otp: resentOtp},
    });
    expect(verifyRes.status()).toBe(200);

    const loginRes = await server.request.post('/api/auth/login', {
      data: {email: 'resend-e2e@example.com', password: 'password123'},
    });
    expect(loginRes.status()).toBe(200);
  });

  test('rejects duplicate registration, wrong login credentials, and password length violations', async () => {
    server = await createE2EServer(
      buildEmailOtpConfig('both', './e2e/.data/test-email-neg.db'),
    );
    const mailbox = attachMailbox(server.app);

    // Too short password rejected
    const shortPw = await server.request.post('/api/auth/register', {
      data: {
        name: 'Short PW',
        email: 'short@example.com',
        password: 'short',
      },
    });
    expect(shortPw.status()).toBe(400);

    // Valid register + verify, then duplicate email rejected
    const reg1 = await server.request.post('/api/auth/register', {
      data: {
        name: 'Dup User',
        email: 'dup@example.com',
        password: 'password123',
      },
    });
    expect(reg1.status()).toBe(200);
    const otp = extractOtp(mailbox.last()!.body);
    await server.request.post('/api/auth/verify-email', {
      data: {email: 'dup@example.com', otp},
    });

    const regDup = await server.request.post('/api/auth/register', {
      data: {
        name: 'Dup User 2',
        email: 'dup@example.com',
        password: 'other-password123',
      },
    });
    if (regDup.status() === 200) {
      // Anti-enumeration with requireEmailVerification: true — must not issue token or overwrite user
      expect((await regDup.json()).data.token).toBeNull();
    } else {
      expect(regDup.status()).toBeGreaterThanOrEqual(400);
    }

    const dupOtherPw = await server.request.post('/api/auth/login', {
      data: {email: 'dup@example.com', password: 'other-password123'},
    });
    expect(dupOtherPw.status()).toBe(401);

    const origLogin = await server.request.post('/api/auth/login', {
      data: {email: 'dup@example.com', password: 'password123'},
    });
    expect(origLogin.status()).toBe(200);
    expect((await origLogin.json()).data.user.name).toBe('Dup User');

    // Unknown email & wrong password rejected
    const unknownLogin = await server.request.post('/api/auth/login', {
      data: {email: 'nobody@example.com', password: 'password123'},
    });
    expect(unknownLogin.status()).toBe(401);

    const wrongPwLogin = await server.request.post('/api/auth/login', {
      data: {email: 'dup@example.com', password: 'wrong-password'},
    });
    expect(wrongPwLogin.status()).toBe(401);
  });
});
