---
sidebar_position: 7
---

# Facebook

Configure Facebook Login under `authentication.providers.social.facebook`. See [Better Auth's Facebook documentation](https://www.better-auth.com/docs/authentication/facebook) for full provider details.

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
        "facebook": {
          "clientId": "env:FACEBOOK_CLIENT_ID",
          "clientSecret": "env:FACEBOOK_CLIENT_SECRET",
          "scopes": ["email", "public_profile"]
        }
      }
    }
  }
}
```

## Meta for Developers Setup

1. Open [Meta for Developers](https://developers.facebook.com/), create an app, and add **Facebook Login**.
2. Under **Facebook Login → Settings → Valid OAuth Redirect URIs**, add:

   ```text
   <application.baseURL>/api/auth/sso/callback/facebook
   ```

## Notes

- **Default scopes**: Better Auth requests `email` and `public_profile` by default.
- **HTTPS in production**: Meta enforces `https:` redirect URIs for non-localhost apps.
