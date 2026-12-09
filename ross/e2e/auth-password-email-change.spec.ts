import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {attachMailbox} from '@tests/helpers/mailbox';

import {createE2EServer, E2EServer} from './helpers/server';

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
      name: 'Rocket E2E - Password & Email Change',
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
      secret: 'e2e-password-email-better-auth-secret-32-chars!',
      delivery: 'both',
      providers: {
        emailAndPassword: {
          enabled: true,
          requireEmailVerification: false,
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

test.describe('OTP Password & Email-Change E2E', () => {
  let server: E2EServer | undefined;

  test.afterEach(async () => {
    if (server) {
      await server.cleanup();
      server = undefined;
    }
  });

  test('completes forgot -> reset -> login, verify/change password with revokeOtherSessions, and email change', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-pw-email-e2e.db'),
    );
    const mailbox = attachMailbox(server.app);

    // 1. Register user
    const regRes = await server.request.post('/api/auth/register', {
      data: {
        name: 'E2E User',
        email: 'user1@example.com',
        password: 'password-one-123',
      },
    });
    expect(regRes.status()).toBe(200);
    mailbox.clear();

    // 2. Forgot password -> capture OTP -> reset password -> login
    const forgotRes = await server.request.post('/api/auth/password/forgot', {
      data: {email: 'user1@example.com'},
    });
    expect(forgotRes.status()).toBe(200);
    const resetOtp = extractOtp(mailbox.last()!.body);

    const resetRes = await server.request.post('/api/auth/password/reset', {
      data: {
        email: 'user1@example.com',
        otp: resetOtp,
        password: 'password-two-123',
      },
    });
    expect(resetRes.status()).toBe(200);

    // 3. Create two sessions with the reset password
    const login1 = await server.request.post('/api/auth/login', {
      data: {email: 'user1@example.com', password: 'password-two-123'},
    });
    expect(login1.status()).toBe(200);
    const token1 = (await login1.json()).data.token as string;

    const login2 = await server.request.post('/api/auth/login', {
      data: {email: 'user1@example.com', password: 'password-two-123'},
    });
    expect(login2.status()).toBe(200);
    const token2 = (await login2.json()).data.token as string;

    // 4. Verify password, then change password with revokeOtherSessions: true
    const verifyRes = await server.request.post('/api/auth/password/verify', {
      headers: {authorization: `Bearer ${token1}`},
      data: {password: 'password-two-123'},
    });
    expect(verifyRes.status()).toBe(200);
    expect((await verifyRes.json()).data.status).toBe(true);

    const changeRes = await server.request.post('/api/auth/password/change', {
      headers: {authorization: `Bearer ${token1}`},
      data: {
        currentPassword: 'password-two-123',
        newPassword: 'password-three-123',
        revokeOtherSessions: true,
      },
    });
    expect(changeRes.status()).toBe(200);
    const activeToken =
      ((await changeRes.json()).data.token as string) || token1;

    const otherSessionMe = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token2}`},
    });
    expect(otherSessionMe.status()).toBe(401);

    // 5. Email change request -> capture OTP -> confirm -> login with new email
    mailbox.clear();
    const changeReqRes = await server.request.post(
      '/api/auth/email/change/request',
      {
        headers: {authorization: `Bearer ${activeToken}`},
        data: {newEmail: 'user2@example.com'},
      },
    );
    expect(changeReqRes.status()).toBe(200);
    const emailOtp = extractOtp(mailbox.last()!.body);

    const changeConfirmRes = await server.request.post(
      '/api/auth/email/change/confirm',
      {
        headers: {authorization: `Bearer ${activeToken}`},
        data: {newEmail: 'user2@example.com', otp: emailOtp},
      },
    );
    expect(changeConfirmRes.status()).toBe(200);

    const newEmailLogin = await server.request.post('/api/auth/login', {
      data: {email: 'user2@example.com', password: 'password-three-123'},
    });
    expect(newEmailLogin.status()).toBe(200);
    const newEmailBody = await newEmailLogin.json();
    expect(newEmailBody.data.user.email).toBe('user2@example.com');
    expect(newEmailBody.data.user.emailVerified).toBe(true);
  });

  test('keeps other sessions active when revokeOtherSessions is false and rejects invalid passwords or OTPs', async () => {
    server = await createE2EServer(
      buildConfig('./e2e/.data/test-pw-email-neg-e2e.db'),
    );
    const mailbox = attachMailbox(server.app);

    const reg = await server.request.post('/api/auth/register', {
      data: {
        name: 'Neg User',
        email: 'neg1@example.com',
        password: 'password-one-123',
      },
    });
    expect(reg.status()).toBe(200);
    const token1 = (await reg.json()).data.token as string;

    const login2 = await server.request.post('/api/auth/login', {
      data: {email: 'neg1@example.com', password: 'password-one-123'},
    });
    expect(login2.status()).toBe(200);
    const token2 = (await login2.json()).data.token as string;

    // Wrong password on verify & change
    const badVerify = await server.request.post('/api/auth/password/verify', {
      headers: {authorization: `Bearer ${token1}`},
      data: {password: 'wrong-password'},
    });
    expect(badVerify.status()).toBe(400);

    const badChange = await server.request.post('/api/auth/password/change', {
      headers: {authorization: `Bearer ${token1}`},
      data: {
        currentPassword: 'wrong-password',
        newPassword: 'password-two-123',
      },
    });
    expect(badChange.status()).toBe(400);

    // Change password with revokeOtherSessions: false keeps token2 valid
    const okChange = await server.request.post('/api/auth/password/change', {
      headers: {authorization: `Bearer ${token1}`},
      data: {
        currentPassword: 'password-one-123',
        newPassword: 'password-two-123',
        revokeOtherSessions: false,
      },
    });
    expect(okChange.status()).toBe(200);

    const me2 = await server.request.get('/api/auth/me', {
      headers: {authorization: `Bearer ${token2}`},
    });
    expect(me2.status()).toBe(200);

    // Invalid OTP on password/reset rejected; valid OTP resets & invalidates old password
    mailbox.clear();
    const forgot = await server.request.post('/api/auth/password/forgot', {
      data: {email: 'neg1@example.com'},
    });
    expect(forgot.status()).toBe(200);
    const resetOtp = extractOtp(mailbox.last()!.body);

    const badReset = await server.request.post('/api/auth/password/reset', {
      data: {
        email: 'neg1@example.com',
        otp: '000000',
        password: 'password-three-123',
      },
    });
    expect(badReset.status()).toBe(400);

    const okReset = await server.request.post('/api/auth/password/reset', {
      data: {
        email: 'neg1@example.com',
        otp: resetOtp,
        password: 'password-three-123',
      },
    });
    expect(okReset.status()).toBe(200);

    const oldPwLogin = await server.request.post('/api/auth/login', {
      data: {email: 'neg1@example.com', password: 'password-two-123'},
    });
    expect(oldPwLogin.status()).toBe(401);

    // Invalid OTP on email/change/confirm rejected
    mailbox.clear();
    const reqChange = await server.request.post(
      '/api/auth/email/change/request',
      {
        headers: {authorization: `Bearer ${token1}`},
        data: {newEmail: 'neg2@example.com'},
      },
    );
    expect(reqChange.status()).toBe(200);

    const badConfirm = await server.request.post(
      '/api/auth/email/change/confirm',
      {
        headers: {authorization: `Bearer ${token1}`},
        data: {newEmail: 'neg2@example.com', otp: '000000'},
      },
    );
    expect(badConfirm.status()).toBe(400);

    // Changing to an already-taken email is rejected
    await server.request.post('/api/auth/register', {
      data: {
        name: 'Taken User',
        email: 'taken@example.com',
        password: 'password-one-123',
      },
    });
    mailbox.clear();
    const reqTaken = await server.request.post(
      '/api/auth/email/change/request',
      {
        headers: {authorization: `Bearer ${token1}`},
        data: {newEmail: 'taken@example.com'},
      },
    );
    if (reqTaken.status() === 200 && mailbox.last()) {
      const takenOtp = extractOtp(mailbox.last()!.body);
      const confirmTaken = await server.request.post(
        '/api/auth/email/change/confirm',
        {
          headers: {authorization: `Bearer ${token1}`},
          data: {newEmail: 'taken@example.com', otp: takenOtp},
        },
      );
      expect(confirmTaken.status()).toBeGreaterThanOrEqual(400);
    } else if (reqTaken.status() === 200) {
      // Anti-enumeration: no OTP sent and email remains unchanged
      const meCheck = await server.request.get('/api/auth/me', {
        headers: {authorization: `Bearer ${token1}`},
      });
      expect((await meCheck.json()).data.user.email).toBe('neg1@example.com');
    } else {
      expect(reqTaken.status()).toBeGreaterThanOrEqual(400);
    }
  });
});
