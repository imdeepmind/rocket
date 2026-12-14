# JWT & JWKS Authentication Example

Demonstrates issuing short-lived asymmetric JWTs via `GET /api/auth/token`, publishing public verification keys at `GET /api/auth/jwks`, and authenticating protected routes with `Authorization: Bearer <jwt>`.

## Configuration

[`auth_jwt_config.json`](./auth_jwt_config.json):

- **JWT**: `expirationTime: "15m"`, `rotationInterval: "30d"`, `gracePeriod: "7d"`.
- **Issuer & Audience**: Both automatically set to `application.baseURL` (`http://localhost:3000`).
- **Protected model**: `notes` (`POST /api/v1/notes/` and `GET /api/v1/notes/` require authentication).

## Running the Example

```bash
export BETTER_AUTH_SECRET="replace-with-a-32-character-minimum-secret!"
export SENDGRID_API_KEY="SG.your-sendgrid-api-key"
ross migrate -c auth_jwt_config.json
ross dev -c auth_jwt_config.json
```

## Quick Verification with curl

### 1. Register / log in to obtain a session token

```bash
SESSION_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"JWT User","email":"jwt@example.com","password":"password123"}' \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.token)")
```

### 2. Exchange the session for a JWT

```bash
JWT=$(curl -s http://localhost:3000/api/auth/token \
  -H "Authorization: Bearer $SESSION_TOKEN" \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.token)")
```

### 3. Inspect public JWKS

```bash
curl -s http://localhost:3000/api/auth/jwks
```

### 4. Call protected routes using the JWT

```bash
curl -s http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer $JWT"

curl -s -X POST http://localhost:3000/api/v1/notes/ \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{"title":"Created with JWT"}'
```
