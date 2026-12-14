---
sidebar_position: 2
---

# Google

Configure Google OAuth 2.0 / OpenID Connect login under `authentication.providers.social.google`. See [Better Auth's Google documentation](https://www.better-auth.com/docs/authentication/google) for full provider details.

## Configuration

```json
{
  "application": {
    "name": "My API",
    "baseURL": "http://localhost:3000"
  },
  "authentication": {
    "enabled": true,
    "secret": "env:BETTER_AUTH_SECRET",
    "providers": {
      "social": {
        "google": {
          "clientId": "env:GOOGLE_CLIENT_ID",
          "clientSecret": "env:GOOGLE_CLIENT_SECRET",
          "scopes": ["openid", "email", "profile"]
        }
      }
    }
  }
}
```

## Google Cloud Console Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and navigate to **APIs & Services → Credentials**.
2. Create an **OAuth 2.0 Client ID** with application type **Web application**.
3. Under **Authorized redirect URIs**, add:

   ```text
   <application.baseURL>/api/auth/sso/callback/google
   ```

   For local testing on `http://localhost:3000`, add `http://localhost:3000/api/auth/sso/callback/google`.

## Notes

- **Default scopes**: When `scopes` is omitted, Better Auth requests `email` and `profile`.
- **Optional fields**: `accessType` (`"offline" | "online"`), `display` (`"page" | "popup" | "touch" | "wap"`), `hd` (restrict sign-in to a Google Workspace domain), and `includeGrantedScopes` (`boolean`).
- **Direct ID token sign-in**: `POST /api/auth/sso/google` supports passing `{ "idToken": { "token": "<google-id-token>" } }` for mobile/native apps using Google Sign-In SDKs.
- **API Keys & JWTs**: Users who sign in with Google can create per-user API keys (`/api/auth/api-keys`) and mint JWTs (`/api/auth/token`) without a password.
