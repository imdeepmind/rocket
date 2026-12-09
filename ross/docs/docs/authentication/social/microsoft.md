---
sidebar_position: 5
---

# Microsoft Entra ID

Configure Microsoft Entra ID (Azure AD) OAuth/OIDC login under `authentication.providers.social.microsoft`. See [Better Auth's Microsoft documentation](https://www.better-auth.com/docs/authentication/microsoft) for full provider details.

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
        "microsoft": {
          "clientId": "env:MICROSOFT_CLIENT_ID",
          "clientSecret": "env:MICROSOFT_CLIENT_SECRET",
          "scopes": ["openid", "profile", "email", "User.Read"]
        }
      }
    }
  }
}
```

## Azure Portal Setup

1. Open **Microsoft Entra admin center** (or **Azure Portal → App registrations → New registration**).
2. Under **Authentication → Add a platform → Web**, add the Redirect URI:

   ```text
   <application.baseURL>/api/auth/sso/callback/microsoft
   ```

3. Under **Certificates & secrets**, create a new **Client secret** and use its **Value** (not its Secret ID) as `clientSecret`.

## Notes

- **Provider key**: Always use `"microsoft"` (not `"microsoft-entra-id"`) in `ross.json`.
- **Scopes**: Better Auth requests `openid`, `profile`, `email`, and `User.Read` by default (adding `offline_access` if you need refresh tokens).
- **Optional fields**: `tenantId` (for single-tenant Entra ID apps or `"organizations"` / `"consumers"`), `authority`, `profilePhotoSize` (`48`, `64`, `96`, `120`, `240`, `360`, `432`, `504`, `648`), and `disableProfilePhoto` (`boolean`).
