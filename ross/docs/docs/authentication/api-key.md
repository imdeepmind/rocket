---
sidebar_position: 4
---

# API Keys

ROSS supports **per-user API keys** powered by Better Auth's [`@better-auth/api-key` plugin](https://www.better-auth.com/docs/plugins/api-key). Signed-in users (whether authenticated with email/password or social SSO) can create, list, inspect, update, and revoke their own API keys, and use them to authenticate API requests via the `x-api-key` header.

Because every API key belongs to a user account, RBAC permissions and user roles apply automatically.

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
    "apiKey": {
      "enabled": true,
      "defaultExpiresIn": "30d",
      "prefix": "rk_"
    }
  }
}
```

### Fields

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | No | `false` | Enables API key endpoints and `x-api-key` authentication. |
| `defaultExpiresIn` | `string` | No | — | Default expiration duration applied when `expiresIn` is omitted (`^[1-9]\d*[smhd]$`). |
| `prefix` | `string` | No | — | Optional prefix prepended to generated keys (for example `"rk_"`). |

## Endpoints

| Method | Path | Auth Required | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/api-keys` | Yes | Create a new API key. Returns the plaintext `key` once. |
| `GET` | `/api/auth/api-keys` | Yes | List API keys owned by the signed-in user. |
| `GET` | `/api/auth/api-keys/:id` | Yes | Get details for a single API key (without plaintext `key`). |
| `PATCH` | `/api/auth/api-keys/:id` | Yes | Update key `name`, `enabled`, or `metadata`. |
| `DELETE` | `/api/auth/api-keys/:id` | Yes | Permanently delete (revoke) an API key. |

## Usage Examples

### 1. Create an API key (`POST /api/auth/api-keys`)

Sign in first (via `/api/auth/login` or `/api/auth/sso/:provider`), then create a key:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/api-keys' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "CI Deploy Key",
    "expiresIn": 2592000,
    "metadata": {
      "environment": "production"
    }
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "API key created successfully",
  "data": {
    "id": "key_01J...",
    "name": "CI Deploy Key",
    "start": "rk_8fA1",
    "prefix": "rk_",
    "key": "rk_8fA1...",
    "enabled": true,
    "expiresAt": "2026-02-14T10:30:00.000Z",
    "metadata": {
      "environment": "production"
    }
  }
}
```

Store `data.key` securely—the full secret is only returned at creation time.

### 2. Authenticate requests with `x-api-key`

```bash
curl -s 'http://localhost:3000/api/auth/me' \
  -H 'x-api-key: rk_8fA1...'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Session retrieved successfully",
  "data": {
    "user": {
      "id": "usr_01J...",
      "name": "Jane Doe",
      "email": "jane@example.com",
      "role": "admin"
    }
  }
}
```

### 3. List, update, and revoke keys

```bash
curl -s -b cookies.txt 'http://localhost:3000/api/auth/api-keys'

curl -s -b cookies.txt -X PATCH 'http://localhost:3000/api/auth/api-keys/key_01J...' \
  -H 'Content-Type: application/json' \
  -d '{ "enabled": false }'

curl -s -b cookies.txt -X DELETE 'http://localhost:3000/api/auth/api-keys/key_01J...'
```

Passing a revoked, disabled, expired, or invalid `x-api-key` on a protected route returns `401 Unauthorized`.
