---
sidebar_position: 4
---

# Apple

Configure Sign in with Apple under `authentication.providers.social.apple`. See [Better Auth's Apple documentation](https://www.better-auth.com/docs/authentication/apple) for generating your client secret JWT.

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
    "trustedOrigins": ["https://appleid.apple.com"],
    "providers": {
      "social": {
        "apple": {
          "clientId": "env:APPLE_CLIENT_ID",
          "clientSecret": "env:APPLE_CLIENT_SECRET",
          "scopes": ["name", "email"]
        }
      }
    }
  }
}
```

## Apple Developer Setup

1. In **Apple Developer → Certificates, Identifiers & Profiles**, register an **App ID** and a **Services ID** (the Services ID identifier becomes `clientId`).
2. Enable **Sign in with Apple** on the Services ID and add your domain and Return URL:

   ```text
   <application.baseURL>/api/auth/sso/callback/apple
   ```

3. Generate a Sign in with Apple private key (`.p8`) and mint a signed ES256 client secret JWT for `clientSecret`.

## Notes

- **`trustedOrigins` requirement**: Apple sends its OAuth callback via cross-origin `POST` (`response_mode=form_post`). Add `"https://appleid.apple.com"` to `authentication.trustedOrigins` so callbacks are accepted.
- **Optional fields**: `appBundleIdentifier` (`string`) and `audience` (`string | string[]`) for validating native iOS `idToken` payloads when your app bundle ID differs from your web Services ID.
- **HTTPS requirement**: Apple does not allow `http://localhost` redirect URIs; use an `https:` domain or tunnel during local testing.
- **Direct ID token sign-in**: Native iOS/macOS apps can pass `{ "idToken": { "token": "<apple-identity-token>", "user": { "name": { "firstName": "Jane", "lastName": "Doe" }, "email": "jane@example.com" } } }` to `POST /api/auth/sso/apple`.
