# Multi-Factor Authentication (MFA) Example

Demonstrates Two-Factor Authentication with TOTP authenticator apps, email OTPs, and single-use backup codes.

## Configuration

[`auth_mfa_config.json`](./auth_mfa_config.json):

- **Email & Password**: Required whenever `authentication.mfa.enabled` is `true`.
- **Email integration**: Required for MFA email OTP delivery (`integrations.email`).
- **MFA settings**: `otpPeriod: "5m"`, `issuer: "ROSS MFA Example"`.

## Running the Example

```bash
export BETTER_AUTH_SECRET="replace-with-a-32-character-minimum-secret!"
export SENDGRID_API_KEY="SG.your-sendgrid-api-key"
ross migrate -c auth_mfa_config.json
ross dev -c auth_mfa_config.json
```

## Quick Verification with curl

### 1. Register and enable MFA

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Bob","email":"bob@example.com","password":"password123"}' \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.token)")

curl -s -X POST http://localhost:3000/api/auth/mfa/enable \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"password":"password123"}'
```

The response returns `totpURI` (scan into an authenticator app) and `backupCodes`.

### 2. Verify initial TOTP code

```bash
curl -s -X POST http://localhost:3000/api/auth/mfa/totp/verify \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"code":"123456"}'
```

### 3. Log in with MFA enabled

```bash
curl -i -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"bob@example.com","password":"password123"}'
```

Login returns `"twoFactorRedirect": true` and a temporary 2FA challenge cookie. Complete the challenge using one of:

- **TOTP**: `POST /api/auth/mfa/totp/verify` with `{"code":"<6-digit-totp>"}`
- **Email OTP**: `POST /api/auth/mfa/otp/send`, then `POST /api/auth/mfa/otp/verify` with `{"code":"<6-digit-otp>"}`
- **Backup code (single-use)**: `POST /api/auth/mfa/backup-codes/verify` with `{"code":"<backup-code>"}`

```bash
curl -s -b cookies.txt -X POST http://localhost:3000/api/auth/mfa/totp/verify \
  -H "Content-Type: application/json" \
  -d '{"code":"123456"}'
```
