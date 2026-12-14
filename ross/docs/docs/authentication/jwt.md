---
sidebar_position: 3
---

# JWT & JWKS

ROSS supports issuing and verifying stateless **JSON Web Tokens (JWTs)** alongside Better Auth sessions via Better Auth's [`jwt` plugin](https://www.better-auth.com/docs/plugins/jwt). When enabled, ROSS automatically generates and rotates `EdDSA` (Ed25519) signing keys, exposes a public JWKS endpoint for external services, and accepts `Authorization: Bearer <jwt>` on protected endpoints.

## Configuration

```json
{
  "application": {
    "name": "My API",
    "baseURL": "https://api.example.com"
  },
  "authentication": {
    "enabled": true,
    "secret": "env:BETTER_AUTH_SECRET",
    "providers": {
      "emailAndPassword": {
        "enabled": true
      }
    },
    "jwt": {
      "enabled": true,
      "expirationTime": "15m",
      "rotationInterval": "30d",
      "gracePeriod": "30d"
    }
  }
}
```

### Fields

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | No | `false` | Enables `GET /api/auth/token`, `GET /api/auth/jwks`, and Bearer JWT verification. |
| `expirationTime` | `string` | No | `"15m"` | Lifetime of issued JWTs (`^[1-9]\d*[smhd]$`). |
| `rotationInterval` | `string` | No | Better Auth default | How often a new signing keypair is generated (`^[1-9]\d*[smhd]$`). |
| `gracePeriod` | `string` | No | Better Auth default | How long retired public keys remain in JWKS so previously issued tokens can still be verified (`^[1-9]\d*[smhd]$`). |

### Claims & Signing Details

- **Algorithm**: `EdDSA` (`Ed25519`) asymmetric keypairs.
- **`iss` and `aud`**: Automatically set to your `application.baseURL` (without trailing slash).
- **User claims**: Includes standard claims (`sub`, `email`, `name`, `emailVerified`, `iat`, `exp`) plus your configured RBAC role field (when `rbac.enabled` is `true`).
- **Not a standalone login method**: `jwt` mints tokens from an existing session, so at least one of `emailAndPassword`, `social`, or `apiKey` must also be enabled.

### Session Bearer Tokens vs JWTs

Both use the `Authorization: Bearer <token>` header, but they serve different purposes:

| | Session Token (`delivery: "bearer"` / `"both"`) | JWT (`jwt.enabled: true`) |
| --- | --- | --- |
| **Issued by** | Returned directly on `/api/auth/login` (`set-auth-token` / `data.token`) | Exchanged from an active session via `GET /api/auth/token` |
| **Revocation** | Instant via `/api/auth/logout` or `/api/auth/sessions/:id` | Valid until `expirationTime` (default `"15m"`) |
| **External verification** | Checked against ROSS's `sessions` table | Verifiable offline by other services using `GET /api/auth/jwks` |

## Endpoints

| Method | Path | Auth Required | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/token` | Yes (session) | Issue a signed JWT for the currently active session. |
| `GET` | `/api/auth/jwks` | No | Return the public JSON Web Key Set (`keys`) for verifying JWTs externally. |

## End-to-End Flow

### 1. Sign in to obtain a session

Authenticate using email/password or a social SSO provider:

```bash
curl -i -c cookies.txt -X POST 'http://localhost:3000/api/auth/login' \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "jane@example.com",
    "password": "StrongPassword123!"
  }'
```

### 2. Exchange the session for a JWT (`GET /api/auth/token`)

Call `GET /api/auth/token` with your session cookie (or session Bearer token if `delivery` is `"bearer"` or `"both"`):

```bash
curl -s -b cookies.txt 'http://localhost:3000/api/auth/token'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "JWT issued successfully",
  "data": {
    "token": "eyJhbGciOiJFZERTQSIsImtpZCI6IjAxSlh..."
  }
}
```

### 3. Call protected endpoints with `Authorization: Bearer <jwt>`

Send the JWT in the `Authorization` header (no cookie required):

```bash
curl -s 'http://localhost:3000/api/auth/me' \
  -H 'Authorization: Bearer eyJhbGciOiJFZERTQSIsImtpZCI6IjAxSlh...'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Session retrieved successfully",
  "data": {
    "user": {
      "id": "usr_01J...",
      "email": "jane@example.com",
      "name": "Jane Doe",
      "role": "admin"
    }
  }
}
```

:::note[Interaction with `authentication.delivery`]

Bearer JWTs are accepted when `authentication.delivery` is omitted, `"bearer"`, or `"both"`. If `authentication.delivery` is explicitly set to `"cookie"`, `Authorization: Bearer <jwt>` headers are rejected on protected endpoints.

:::

### 4. Verify tokens in external services (`GET /api/auth/jwks`)

Microservices or API gateways can fetch public keys from `GET /api/auth/jwks` and verify tokens locally without calling ROSS on every request:

```bash
curl -s 'http://localhost:3000/api/auth/jwks'
```

Response (`200 OK`):

```json
{
  "keys": [
    {
      "crv": "Ed25519",
      "x": "3x9...",
      "kty": "OKP",
      "kid": "01JX..."
    }
  ]
}
```

When verifying externally, validate `alg: "EdDSA"`, `iss: "<application.baseURL>"`, and `aud: "<application.baseURL>"`.
