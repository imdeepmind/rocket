# Email & Password Authentication Example

Demonstrates basic email/password registration, login, session inspection, protected CRUD routes, and logout using SQLite.

## Configuration

[`auth_email_password_config.json`](./auth_email_password_config.json):

- **Delivery**: `"both"` (sets an HTTP-only session cookie and returns a Bearer session token).
- **Email verification**: `requireEmailVerification: false` so you can test locally without configuring an email provider. To enable OTP email verification, set `requireEmailVerification: true` and configure `integrations.email`.
- **Protected model**: `notes` (`POST /api/v1/notes/` and `GET /api/v1/notes/` require authentication).

## Running the Example

```bash
export BETTER_AUTH_SECRET="replace-with-a-32-character-minimum-secret!"
export SENDGRID_API_KEY="SG.your-sendgrid-api-key"
ross migrate -c auth_email_password_config.json
ross dev -c auth_email_password_config.json
```

## Quick Verification with curl

### 1. Register a user

```bash
curl -s -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Alice","email":"alice@example.com","password":"password123"}'
```

### 2. Log in and capture the Bearer token

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"password123"}' \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.token)")
```

### 3. Inspect current user and call a protected route

```bash
curl -s http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer $TOKEN"

curl -s -X POST http://localhost:3000/api/v1/notes/ \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Authenticated Note"}'
```

### 4. Log out

```bash
curl -s -X POST http://localhost:3000/api/auth/logout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}'
```
