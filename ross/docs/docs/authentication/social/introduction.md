---
sidebar_position: 1
---

# Overview

ROSS supports OAuth 2.0 and OpenID Connect (OIDC) social sign-in powered by **[Better Auth](https://www.better-auth.com/docs/authentication/other-social-providers)**. You configure one or more providers under `authentication.providers.social`, register the generated callback URL with each provider, and ROSS handles the authorization redirect, state verification, token exchange, user provisioning, and account linking.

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
    "trustedOrigins": ["https://app.example.com"],
    "providers": {
      "social": {
        "google": {
          "clientId": "env:GOOGLE_CLIENT_ID",
          "clientSecret": "env:GOOGLE_CLIENT_SECRET",
          "scopes": ["openid", "email", "profile"]
        },
        "github": {
          "clientId": "env:GITHUB_CLIENT_ID",
          "clientSecret": "env:GITHUB_CLIENT_SECRET",
          "scopes": ["read:user", "user:email"]
        }
      }
    }
  }
}
```

### Provider Fields

Each key under `authentication.providers.social` must be a valid Better Auth provider ID (`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$`):

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `clientId` | `string` | **Yes** | — | OAuth Client ID issued by the provider. |
| `clientSecret` | `string` | **Yes** | — | OAuth Client Secret issued by the provider. |
| `scopes` | `string[]` | No | Provider default | Optional scopes to request instead of or in addition to the provider's defaults. |

### Callback URL Convention

ROSS automatically configures the OAuth redirect URI for every provider using `application.baseURL`:

```text
<application.baseURL>/api/auth/sso/callback/<provider>
```

For example, with `"baseURL": "http://localhost:3000"`, Google uses `http://localhost:3000/api/auth/sso/callback/google` and GitHub uses `http://localhost:3000/api/auth/sso/callback/github`.

## Endpoints

| Method | Path | Auth Required | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/sso/:provider` | No | Start OAuth sign-in (returns authorization URL) or sign in directly with an `idToken`. |
| `GET` | `/api/auth/sso/callback/:id` | No | OAuth callback endpoint that validates `code` and `state`, sets the session cookie, and redirects. |
| `GET` | `/api/auth/accounts` | Yes | List all linked authentication providers for the current user. |
| `POST` | `/api/auth/accounts/link` | Yes | Link an additional social provider to the currently signed-in user. |
| `DELETE` | `/api/auth/accounts/:providerId` | Yes | Unlink a social provider from the current user. |

## End-to-End OAuth Flow

### 1. Initiate Sign-In (`POST /api/auth/sso/:provider`)

From your frontend app (on the same browser session that will handle the callback):

```js
const res = await fetch('http://localhost:3000/api/auth/sso/google', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    callbackURL: 'http://localhost:3000/api/auth/me',
    errorCallbackURL: 'http://localhost:3000/login?error=oauth',
    disableRedirect: true,
  }),
});
const { data } = await res.json();
window.location.href = data.url;
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Social sign-in initiated",
  "data": {
    "redirect": true,
    "url": "https://accounts.google.com/o/oauth2/v2/auth?client_id=...&state=...&redirect_uri=..."
  }
}
```

Available body fields on `POST /api/auth/sso/:provider`:

- `callbackURL` (`string`): Where to redirect the browser after login succeeds.
- `newUserCallbackURL` (`string`): Optional redirect URL used only when a brand-new user is created.
- `errorCallbackURL` (`string`): Optional redirect URL if OAuth fails or is cancelled.
- `disableRedirect` (`boolean`): When `true`, returns `{ redirect, url }` JSON for client-side navigation.
- `scopes` (`string[]`): Override/extend scopes for this sign-in request.
- `loginHint` (`string`): Pre-fill email/username on supported providers.
- `requestSignUp` (`boolean`): Hint to the provider to show sign-up instead of sign-in.
- `additionalParams` (`Record<string, string>`): Extra query parameters forwarded to the authorization URL.
- `idToken` (`object`): Direct ID token sign-in for native/mobile apps (skips browser redirect).

### 2. Provider Callback (`GET /api/auth/sso/callback/:id`)

After the user approves access, the provider redirects their browser to `<baseURL>/api/auth/sso/callback/:provider?code=...&state=...`. ROSS verifies the `state` cookie, exchanges the code for tokens, creates or links the user in `users` and `accounts`, sets the session cookie, and responds with `302 Found` to `callbackURL`.

### 3. Direct ID Token Sign-In (Mobile / Native Apps)

For providers that support ID tokens (such as Google and Apple), mobile/native clients can exchange an ID token directly without a browser redirect:

```bash
curl -i -c cookies.txt -X POST 'http://localhost:3000/api/auth/sso/google' \
  -H 'Content-Type: application/json' \
  -d '{
    "idToken": {
      "token": "<provider-id-token>",
      "nonce": "<optional-nonce>"
    }
  }'
```

### 4. List, Link, and Unlink Accounts

```bash
curl -s -b cookies.txt 'http://localhost:3000/api/auth/accounts'
```

Response (`200 OK`):

```json
{
  "code": 200,
  "message": "Accounts retrieved successfully",
  "data": {
    "accounts": [
      {
        "id": "acc_01J...",
        "providerId": "google",
        "accountId": "109283...",
        "scopes": ["openid", "email", "profile"]
      }
    ]
  }
}
```

To link another provider to the signed-in user or unlink one:

```bash
curl -s -b cookies.txt -X POST 'http://localhost:3000/api/auth/accounts/link' \
  -H 'Content-Type: application/json' \
  -d '{
    "provider": "github",
    "callbackURL": "http://localhost:3000/api/auth/accounts"
  }'

curl -s -b cookies.txt -X DELETE 'http://localhost:3000/api/auth/accounts/github'
```

## Troubleshooting `state_mismatch`

When initiating OAuth, Better Auth stores an encrypted/signed `better-auth.state` cookie in the client browser and verifies it on callback. If you see `?error=state_mismatch`:

1. **Do not start in `curl` and finish in a browser**: The `better-auth.state` cookie belongs to `curl`, not your browser. Trigger `POST /api/auth/sso/:provider` from the same browser that will visit the provider URL.
2. **Do not mix `localhost` and `127.0.0.1`**: If `application.baseURL` is `http://localhost:3000`, initiate the `POST` from `http://localhost:3000` (not `http://127.0.0.1:3000`), otherwise the browser will not send the state cookie back to `localhost`.
3. **Cross-origin frontends**: If your frontend runs on a different origin (e.g. `https://app.example.com` calling `https://api.example.com`), add the frontend origin to `authentication.trustedOrigins` and send `credentials: 'include'` on `fetch`.

## Supported Providers (36 Built-In)

### Major Providers

- [Google](./google.md) (`google`)
- [GitHub](./github.md) (`github`)
- [Apple](./apple.md) (`apple`)
- [Microsoft Entra ID](./microsoft.md) (`microsoft`)
- [Discord](./discord.md) (`discord`)
- [Facebook](./facebook.md) (`facebook`)
- [GitLab](./gitlab.md) (`gitlab`)
- [LinkedIn](./linkedin.md) (`linkedin`)
- [Slack](./slack.md) (`slack`)
- [Twitter / X](./twitter.md) (`twitter`)

### Additional Built-In Providers

- [Developer & Productivity](./developer-productivity.md): `atlassian`, `cloudflare`, `dropbox`, `figma`, `huggingface`, `linear`, `notion`, `railway`, `vercel`, `zoom`
- [Community & Media](./community-media.md): `kakao`, `kick`, `line`, `naver`, `reddit`, `roblox`, `spotify`, `tiktok`, `twitch`, `vk`, `wechat`
- [Enterprise & Commerce](./enterprise-commerce.md): `cognito`, `paybin`, `paypal`, `polar`, `salesforce`
