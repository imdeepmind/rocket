---
sidebar_position: 1
---

# Introduction

ROSS includes a configuration-driven authentication layer powered by **[Better Auth](https://www.better-auth.com/)**. You declare your login methods, session settings, and security options in `ross.json`, and ROSS automatically creates the required database tables, mounts REST endpoints under `/api/auth/*`, protects private routes, and publishes OpenAPI security schemes.

If you want to explore the underlying authentication concepts or provider behavior in detail, see the [Better Auth documentation](https://www.better-auth.com/docs/introduction).

Authentication is optional at the top level. When omitted or set to `"enabled": false`, all generated routes are public, and setting `"authorization": true` on any route is rejected at startup.

## Authentication Capabilities

| Feature | Config Key | What It Provides | Guide |
| --- | --- | --- | --- |
| Email & Password | `providers.emailAndPassword` | Sign up, login, email OTP verification, password reset, email change | [Email & Password](./email-password.md) |
| Social SSO | `providers.social.<provider>` | OAuth 2.0 / OIDC sign-in and account linking (Google, GitHub, Apple, and 30+ more) | [Social SSO](./social/introduction.md) |
| JWT & JWKS | `jwt` | Issue signed `EdDSA` JWTs from sessions and expose public JWKS keys | [JWT & JWKS](./jwt.md) |
| API Keys | `apiKey` | Per-user API keys sent in `x-api-key` | [API Keys](./api-key.md) |
| Multi-Factor Auth | `mfa` | TOTP authenticator apps, email OTP codes, and backup recovery codes | [MFA](./mfa.md) |

## Configuration

Authentication is configured at the top level of `ross.json` and requires `application.baseURL`:

```json
{
  "application": {
    "name": "My API",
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
    "trustedOrigins": ["https://app.example.com"],
    "delivery": "both",
    "session": {
      "expiresIn": "7d",
      "updateAge": "1d",
      "cookie": {
        "secure": true,
        "httpOnly": true,
        "sameSite": "lax"
      }
    },
    "rateLimit": {
      "enabled": true,
      "window": "1m",
      "max": 30
    },
    "providers": {
      "emailAndPassword": {
        "enabled": true,
        "requireEmailVerification": true
      },
      "social": {
        "google": {
          "clientId": "env:GOOGLE_CLIENT_ID",
          "clientSecret": "env:GOOGLE_CLIENT_SECRET"
        }
      }
    },
    "mfa": {
      "enabled": true
    },
    "apiKey": {
      "enabled": true
    },
    "jwt": {
      "enabled": true
    }
  }
}
```

### Top-Level Fields

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | **Yes** | — | Enables authentication. When `false`, no other fields may be present inside `authentication`. |
| `secret` | `string` | **Yes** | — | Secret used to sign sessions, cookies, and encrypted tokens. Minimum 32 characters. |
| `trustedOrigins` | `string[]` | No | `[]` | Additional browser origins permitted for cross-origin auth requests and `callbackURL` redirects (must be `https:`, or `http:` for `localhost`/`127.0.0.1`). Multiple frontends sharing one API can all be listed here, alongside configuring `application.cors` for browser CORS headers. |
| `delivery` | `"cookie" \| "bearer" \| "both"` | No | Cookie-only | Controls how clients can send session tokens and JWTs on protected requests. |
| `session` | `object` | No | Better Auth defaults | Configures session lifetime (`expiresIn`, `updateAge`, `storeInDatabase`) and cookie attributes (`cookie`). |
| `rateLimit` | `object` | No | — | Auth-specific rate limit settings (`enabled`, `window`, `max`). |
| `providers` | `object` | **Yes** (unless `apiKey.enabled` is `true`) | — | Configures `emailAndPassword` and/or `social` login providers. |
| `mfa` | `object` | No | `{ "enabled": false }` | Enables two-factor authentication (requires `integrations.email` and `emailAndPassword.enabled: true`). |
| `apiKey` | `object` | No | `{ "enabled": false }` | Enables per-user API keys via `x-api-key`. |
| `jwt` | `object` | No | `{ "enabled": false }` | Enables `GET /api/auth/token`, `GET /api/auth/jwks`, and Bearer JWT verification. |

### `session` Fields

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `expiresIn` | `string` | `"7d"` | Session lifetime duration (`^\d+[smhd]$`, converted to seconds for Better Auth). |
| `updateAge` | `string` | `"1d"` | How frequently an active session's expiration is refreshed (`^\d+[smhd]$`). |
| `storeInDatabase` | `boolean` | `true` | When `true`, sessions and OTPs are stored in the SQL database. When `false`, Better Auth uses `infrastructure.cache` (`secondaryStorage`) for sessions, OTPs/verifications, and auth rate limits. |

### `session.cookie` Fields

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `prefix` | `string` | `"better-auth"` | Cookie name prefix (for example `better-auth.session_token`). |
| `secure` | `boolean` | `false` | Sends cookies only over HTTPS. Set to `true` in production. |
| `httpOnly` | `boolean` | `true` | Blocks client-side JavaScript from reading auth cookies. |
| `sameSite` | `"lax" \| "strict" \| "none"` | `"lax"` | Controls cross-site cookie behavior. Use `"none"` with `"secure": true` for cross-site SPAs. |
| `domain` | `string` | — | Optional cookie domain scope (for example `.example.com`). |

### `rateLimit` Fields

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` in production | Enables Better Auth's built-in endpoint rate limiting. |
| `window` | `string` | `"10s"` | Rolling rate-limit window duration (`^\d+[smhd]$`, for example `"1m"`). |
| `max` | `integer` | `100` | Maximum number of requests allowed per `window`. |

## How Clients Authenticate Requests

Every login flow creates a database-backed session and sets a session cookie in the HTTP response. Depending on `authentication.delivery` and enabled plugins, clients can authenticate subsequent requests in three ways:

1. **Session Cookie (default)**: Browsers automatically attach the `Set-Cookie` value from `/api/auth/login` or `/api/auth/sso/callback/:provider`. In `curl`, save and reuse cookies with `-c cookies.txt` and `-b cookies.txt`.
2. **Bearer Token (`delivery: "bearer"` or `"both"`, or `jwt.enabled: true`)**:
   - When `delivery` is `"bearer"` or `"both"`, login responses include a `set-auth-token` header containing an **opaque, database-backed session token** (instantly revocable on logout/session revocation). Clients send it in `Authorization: Bearer <session-token>`.
   - When `jwt.enabled` is `true` (and `delivery` is omitted, `"bearer"`, or `"both"`), clients can exchange an active session at `GET /api/auth/token` for a **stateless signed `EdDSA` JWT** and send `Authorization: Bearer <jwt>`. Unlike session tokens, JWTs remain valid until `expirationTime` and can be verified offline by other services via `GET /api/auth/jwks`.
3. **API Key (`apiKey.enabled: true`)**: Clients send a user-owned API key in the `x-api-key: <key>` header.

If `delivery` is explicitly set to `"cookie"`, Bearer tokens are not accepted.

## Core Profile, Session & Account Endpoints

When `authentication.enabled` is `true`, these endpoints are always available:

| Method | Path | Auth Required | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/me` | Yes | Return the currently authenticated user profile and RBAC role. |
| `PATCH` | `/api/auth/me` | Yes | Update the current user's profile (`name`, `image`). |
| `DELETE` | `/api/auth/me` | Yes | Permanently delete the current user account. |
| `POST` | `/api/auth/logout` | Yes | Sign out and revoke the active session. |
| `GET` | `/api/auth/sessions` | Yes | List all active sessions for the current user. |
| `DELETE` | `/api/auth/sessions/:id` | Yes | Revoke a specific session. |
| `POST` | `/api/auth/sessions/revoke-others` | Yes | Revoke every session except the current one. |
| `POST` | `/api/auth/sessions/revoke-all` | Yes | Revoke all sessions including the current one. |
| `GET` | `/api/auth/accounts` | Yes | List linked credential and social accounts for the current user. |
| `POST` | `/api/auth/accounts/link` | Yes | Start linking an additional social provider to the current user. |
| `DELETE` | `/api/auth/accounts/:providerId` | Yes | Unlink a social provider from the current user. |

### Fetch Current User (`GET /api/auth/me`)

```bash
curl -s -b cookies.txt 'http://localhost:3000/api/auth/me'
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
      "emailVerified": true,
      "image": null,
      "role": "admin",
      "createdAt": "2026-01-15T10:30:00.000Z",
      "updatedAt": "2026-01-15T10:30:00.000Z"
    }
  }
}
```

### Update Profile (`PATCH /api/auth/me`)

```bash
curl -s -b cookies.txt -X PATCH 'http://localhost:3000/api/auth/me' \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Jane Smith",
    "image": "https://cdn.example.com/avatar.png"
  }'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Profile updated successfully",
  "data": {
    "user": {
      "id": "usr_01J...",
      "name": "Jane Smith",
      "email": "jane@example.com",
      "emailVerified": true,
      "image": "https://cdn.example.com/avatar.png"
    }
  }
}
```

### List & Revoke Sessions

```bash
curl -s -b cookies.txt 'http://localhost:3000/api/auth/sessions'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Sessions retrieved successfully",
  "data": {
    "sessions": [
      {
        "id": "ses_01J...",
        "userId": "usr_01J...",
        "token": "...",
        "expiresAt": "2026-01-22T10:30:00.000Z",
        "ipAddress": "127.0.0.1",
        "userAgent": "curl/8.7.1"
      }
    ]
  }
}
```

To revoke a single session, revoke all other sessions, or sign out:

```bash
curl -s -b cookies.txt -X DELETE 'http://localhost:3000/api/auth/sessions/ses_01J...'
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/sessions/revoke-others'
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/logout'
```

## Error Responses

All auth routes return errors using ROSS's standard `{ code, message, data }` envelope. For example, an unauthenticated request to `/api/auth/me` returns `401`:

```json
{
  "code": 401,
  "message": "Invalid or expired authentication token",
  "data": null
}
```

## Extending the `users` Model

You do not need to define `users` in `data.models`—ROSS creates it automatically when `authentication.enabled` is `true` with `id` (`string`), `name`, `email`, `emailVerified`, `image`, `createdAt`, `updatedAt` (plus `twoFactorEnabled` when `mfa.enabled` is `true`).

To add custom columns, indexes, or relations to `users`, declare only your additional fields under `data.models.users`:

```json
{
  "data": {
    "models": {
      "users": {
        "fields": {
          "role": { "type": "string", "nullable": false, "default": "user" },
          "company": { "type": "string", "nullable": true }
        }
      }
    }
  }
}
```

- Do not redeclare ROSS's core auth fields (`id`, `name`, `email`, `emailVerified`, `image`, `createdAt`, `updatedAt`, `twoFactorEnabled`) in `data.models.users.fields`; startup validation rejects overrides of those locked columns.
- Other auth tables (`sessions`, `accounts`, `verifications`, `apikeys`, `twoFactors`, `jwks`) are managed automatically and cannot be overridden in `data.models`.

## Startup Validation Rules

- `application.baseURL` is required and must use `https:` (or `http:` for `localhost` / `127.0.0.1`).
- `authentication.secret` is required and must be at least 32 characters long.
- At least one authentication method must be enabled (`emailAndPassword.enabled`, at least one provider under `providers.social`, or `apiKey.enabled`).
- Model names `sessions`, `accounts`, `verifications`, `apikeys`, `twoFactors`, and `jwks` are reserved in `data.models` when authentication is enabled.
- Auto-generated CRUD endpoints for `users` (`model.<variant>.users.*`) are disabled by default to prevent accidental exposure of user records.
