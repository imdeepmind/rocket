---
sidebar_position: 2
---

# Email & Password

The `emailAndPassword` provider enables user registration, email/password sign-in, email OTP verification, password reset, and email-change confirmation.

## Configuration

```json
{
  "application": {
    "name": "My API",
    "baseURL": "http://localhost:3000"
  },
  "integrations": {
    "email": {
      "provider": "sendgrid",
      "config": {
        "apiKey": "env:SENDGRID_API_KEY",
        "fromEmail": "noreply@example.com"
      }
    }
  },
  "authentication": {
    "enabled": true,
    "secret": "env:BETTER_AUTH_SECRET",
    "delivery": "both",
    "providers": {
      "emailAndPassword": {
        "enabled": true,
        "requireEmailVerification": true,
        "minPasswordLength": 8,
        "maxPasswordLength": 128,
        "otpExpiresIn": "5m"
      }
    }
  }
}
```

### Fields

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | No | `false` | Enables email/password authentication and mounts its endpoints. |
| `requireEmailVerification` | `boolean` | No | `true` | Blocks login until the user verifies their email with an OTP. |
| `minPasswordLength` | `integer` | No | `8` | Minimum allowed password length ($\ge 1$). |
| `maxPasswordLength` | `integer` | No | `128` | Maximum allowed password length ($\ge$ `minPasswordLength`). |
| `otpExpiresIn` | `string` | No | `"5m"` | Expiry duration for verification and password-reset OTPs (`^[1-9]\d*[smhd]$`). |

:::info[Email integration required]

When `emailAndPassword.enabled` is `true`, `integrations.email` must be configured (for example `sendgrid`, `aws-ses`, or `dummy` in local development). ROSS uses this integration to deliver verification and password-reset OTPs.

:::

## Endpoints Overview

| Method | Path | Auth Required | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | No | Create a new account with `name`, `email`, and `password`. |
| `POST` | `/api/auth/verify-email/send` | No | Send or resend a verification OTP to `email`. |
| `POST` | `/api/auth/verify-email` | No | Confirm an email address using `email` and `otp`. |
| `POST` | `/api/auth/login` | No | Sign in with `email` and `password`. |
| `POST` | `/api/auth/password/forgot` | No | Send a password-reset OTP to `email`. |
| `POST` | `/api/auth/password/reset` | No | Reset a forgotten password using `email`, `otp`, and `password`. |
| `POST` | `/api/auth/password/change` | Yes | Change password while signed in. |
| `POST` | `/api/auth/password/verify` | Yes | Verify the current user's password. |
| `POST` | `/api/auth/email/change` | Yes | Request an email address change. |
| `GET` | `/api/auth/email/change/confirm` | No | Confirm an email change using the `token` query parameter. |

## Registration & Email Verification

### 1. Register (`POST /api/auth/register`)

```bash
curl -i -c cookies.txt -X POST 'http://localhost:3000/api/auth/register' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Jane Doe",
    "email": "jane@example.com",
    "password": "StrongPassword123!"
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "User registered successfully",
  "data": {
    "token": null,
    "user": {
      "id": "usr_01J...",
      "email": "jane@example.com",
      "name": "Jane Doe",
      "emailVerified": false,
      "image": null,
      "createdAt": "2026-01-15T10:30:00.000Z",
      "updatedAt": "2026-01-15T10:30:00.000Z"
    }
  }
}
```

- When `requireEmailVerification` is `true` (default), `token` is `null` and ROSS immediately emails a verification OTP to `jane@example.com`.
- When `requireEmailVerification` is `false`, `token` is populated, a session cookie is set immediately, and the user can make authenticated requests right away.

### 2. Verify Email (`POST /api/auth/verify-email`)

If needed, you can resend the OTP at any time:

```bash
curl -s -X POST 'http://localhost:3000/api/auth/verify-email/send' \
  -H 'Content-Type: application/json' \
  -d '{ "email": "jane@example.com" }'
```

Submit the OTP received by email:

```bash
curl -i -c cookies.txt -X POST 'http://localhost:3000/api/auth/verify-email' \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "jane@example.com",
    "otp": "482910"
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Email verified successfully",
  "data": {
    "status": true,
    "token": "...",
    "user": {
      "id": "usr_01J...",
      "email": "jane@example.com",
      "name": "Jane Doe",
      "emailVerified": true
    }
  }
}
```

## Login (`POST /api/auth/login`)

```bash
curl -i -c cookies.txt -X POST 'http://localhost:3000/api/auth/login' \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "jane@example.com",
    "password": "StrongPassword123!",
    "rememberMe": true
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Login successful",
  "data": {
    "redirect": false,
    "token": "...",
    "user": {
      "id": "usr_01J...",
      "email": "jane@example.com",
      "name": "Jane Doe",
      "emailVerified": true
    }
  }
}
```

- The response includes a `Set-Cookie` header (saved to `cookies.txt` above).
- When `authentication.delivery` is `"bearer"` or `"both"`, the response also includes a `set-auth-token` header containing the session token for `Authorization: Bearer <token>`.
- If the user has MFA enabled, `/api/auth/login` returns `{ "twoFactorRedirect": true, "twoFactorMethods": [...] }` instead of a session; see [MFA](./mfa.md).

## Password Reset & Password Change

### Forgot Password (`POST /api/auth/password/forgot`)

```bash
curl -s -X POST 'http://localhost:3000/api/auth/password/forgot' \
  -H 'Content-Type: application/json' \
  -d '{ "email": "jane@example.com" }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Password reset OTP sent",
  "data": {
    "success": true
  }
}
```

### Reset Password (`POST /api/auth/password/reset`)

```bash
curl -s -X POST 'http://localhost:3000/api/auth/password/reset' \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "jane@example.com",
    "otp": "739104",
    "password": "NewStrongPassword456!"
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Password reset successfully",
  "data": {
    "success": true
  }
}
```

### Change Password (`POST /api/auth/password/change`)

Requires an active session:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/password/change' \
  -H 'Content-Type: application/json' \
  -d '{
    "currentPassword": "NewStrongPassword456!",
    "newPassword": "AnotherPassword789!",
    "revokeOtherSessions": true
  }'
```

### Verify Password (`POST /api/auth/password/verify`)

Useful for step-up confirmation before sensitive UI actions:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/password/verify' \
  -H 'Content-Type: application/json' \
  -d '{ "password": "AnotherPassword789!" }'
```

## Change Email

Requires an active session. ROSS sends a confirmation link to the new email address:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/email/change' \
  -H 'Content-Type: application/json' \
  -d '{
    "newEmail": "jane.new@example.com",
    "callbackURL": "http://localhost:3000/api/auth/me"
  }'
```

Clicking the link calls `GET /api/auth/email/change/confirm?token=...`, updates the user's email, and redirects to `callbackURL`.

## Common Errors

| HTTP Status | Scenario |
| --- | --- |
| `400` | Invalid OTP, expired OTP, password shorter than `minPasswordLength`, or wrong `currentPassword`. |
| `401` | Wrong email or password on `/api/auth/login`, or missing/expired session on protected routes. |
| `403` | Email not verified yet when `requireEmailVerification` is `true`. |
| `422` | Account with that `email` already exists on `/api/auth/register`. |
