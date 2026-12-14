---
sidebar_position: 5
---

# Multi-Factor Authentication (MFA)

ROSS supports two-factor authentication powered by Better Auth's [`twoFactor` plugin](https://www.better-auth.com/docs/plugins/2fa), supporting **TOTP authenticator apps**, **email OTP codes**, and **one-time backup recovery codes**.

## Configuration

```json
{
  "application": {
    "name": "My App",
    "baseURL": "https://api.example.com"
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
    "providers": {
      "emailAndPassword": {
        "enabled": true
      }
    },
    "mfa": {
      "enabled": true,
      "otpPeriod": "5m",
      "issuer": "My App"
    }
  }
}
```

### Fields

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | No | `false` | Enables MFA routes and second-factor challenges on password login. |
| `otpPeriod` | `string` | No | `"5m"` | Lifetime for email MFA OTP codes (`^[1-9]\d*[smhd]$`). |
| `issuer` | `string` | No | `application.name` | Account issuer label displayed in authenticator apps (Google Authenticator, 1Password, Authy). |

### Why There Is No Global `method` in `ross.json`

Setting `authentication.mfa.enabled: true` turns on **all three** second-factor capabilities on the server at once (TOTP authenticator apps, email OTPs, and backup recovery codes). Instead of forcing one global method in `ross.json`, each user chooses their preferred method (`"totp"` or `"otp"`) when calling `POST /api/auth/mfa/enable`.

### Startup & Behavior Requirements

When `authentication.mfa.enabled` is `true`:

- `integrations.email` must be configured (used to send MFA email OTPs).
- `authentication.providers.emailAndPassword.enabled` must be `true` (enabling/disabling MFA and generating TOTP/backup codes require password verification, and second-factor challenges run on email/password login rather than social SSO callbacks).

## Endpoints

| Method | Path | Auth Required | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/mfa/enable` | Yes | Enable 2FA (`password`, optional `method`: `"totp"` \| `"otp"`, `issuer`). |
| `POST` | `/api/auth/mfa/disable` | Yes | Disable 2FA (`password`). |
| `POST` | `/api/auth/mfa/totp/uri` | Yes | Retrieve the signed-in user's TOTP URI (`password`). |
| `POST` | `/api/auth/mfa/totp/verify` | 2FA cookie or session | Verify a 6-digit TOTP code (`code`, optional `trustDevice`). |
| `POST` | `/api/auth/mfa/otp/send` | 2FA cookie or session | Email a 2FA OTP code to the user. |
| `POST` | `/api/auth/mfa/otp/verify` | 2FA cookie or session | Verify an email 2FA OTP (`code`, optional `trustDevice`). |
| `POST` | `/api/auth/mfa/backup-codes/generate` | Yes | Regenerate backup recovery codes (`password`). |
| `POST` | `/api/auth/mfa/backup-codes/verify` | 2FA cookie | Complete sign-in with a backup code (`code`, optional `trustDevice`, `disableSession`). |

## Step-by-Step Walkthroughs

### 1. Enroll a User (TOTP or Email OTP)

#### Option A — TOTP Authenticator App (`"method": "totp"`, default)

Call `POST /api/auth/mfa/enable` while signed in:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/enable' \
  -H 'Content-Type: application/json' \
  -d '{
    "password": "StrongPassword123!",
    "method": "totp"
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Two-factor authentication enabled",
  "data": {
    "totpURI": "otpauth://totp/My%20App:jane@example.com?secret=JBSWY3DPEHPK3PXP&issuer=My%20App",
    "backupCodes": [
      "a1b2c-3d4e5",
      "f6g7h-8i9j0"
    ]
  }
}
```

Render `totpURI` as a QR code for the user's authenticator app, then confirm enrollment by verifying a 6-digit code:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/totp/verify' \
  -H 'Content-Type: application/json' \
  -d '{ "code": "123456" }'
```

#### Option B — Email OTP (`"method": "otp"`)

If a user prefers email codes without setting up an authenticator app, pass `"method": "otp"`:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/enable' \
  -H 'Content-Type: application/json' \
  -d '{
    "password": "StrongPassword123!",
    "method": "otp"
  }'
```

This enables 2FA immediately on the account without returning a `totpURI`.

### 2. Sign In When MFA Is Enabled

1. Call `POST /api/auth/login` as usual:

```bash
curl -i -c mfa-cookies.txt -X POST 'http://localhost:3000/api/auth/login' \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "jane@example.com",
    "password": "StrongPassword123!"
  }'
```

Instead of issuing a full session, the server sets a temporary 2FA cookie and returns:

```json
{
  "code": 200,
  "message": "Login successful",
  "data": {
    "twoFactorRedirect": true,
    "twoFactorMethods": ["totp", "otp"]
  }
}
```

2. Complete the challenge using **any** of the three methods below (pass `"trustDevice": true` to skip MFA prompts on the same browser/client for 30 days):

- **Option A — TOTP Authenticator App:**

  ```bash
  curl -i -b mfa-cookies.txt -c cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/totp/verify' \
    -H 'Content-Type: application/json' \
    -d '{
      "code": "123456",
      "trustDevice": true
    }'
  ```

- **Option B — Email OTP:**

  ```bash
  curl -s -b mfa-cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/otp/send'
  curl -i -b mfa-cookies.txt -c cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/otp/verify' \
    -H 'Content-Type: application/json' \
    -d '{ "code": "654321" }'
  ```

- **Option C — One-Time Backup Code:**

  ```bash
  curl -i -b mfa-cookies.txt -c cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/backup-codes/verify' \
    -H 'Content-Type: application/json' \
    -d '{ "code": "a1b2c-3d4e5" }'
  ```

Each verification endpoint responds with the authenticated user and sets the full session cookie (and `set-auth-token` if `delivery` allows).

### 3. How Backup Codes Work (Emergency Recovery)

Backup codes are **single-use recovery codes** for when a user cannot access their normal second factor (for example, they lost their phone/authenticator app or cannot receive email OTPs).

- **One-time use**: Once a backup code succeeds on `POST /api/auth/mfa/backup-codes/verify`, it is removed from the user's stored backup codes. Reusing the same code fails with `401 Unauthorized` (`INVALID_BACKUP_CODE`) and counts toward Better Auth's 2FA attempt lockout.
- **Regenerating codes**: Calling `POST /api/auth/mfa/backup-codes/generate` issues a brand-new set of backup codes and invalidates all previous ones.

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/backup-codes/generate' \
  -H 'Content-Type: application/json' \
  -d '{ "password": "StrongPassword123!" }'

curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/mfa/disable' \
  -H 'Content-Type: application/json' \
  -d '{ "password": "StrongPassword123!" }'
```
