---
sidebar_position: 9
---

# LinkedIn

Configure LinkedIn OpenID Connect login under `authentication.providers.social.linkedin`. See [Better Auth's LinkedIn documentation](https://www.better-auth.com/docs/authentication/linkedin) for full provider details.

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
        "linkedin": {
          "clientId": "env:LINKEDIN_CLIENT_ID",
          "clientSecret": "env:LINKEDIN_CLIENT_SECRET",
          "scopes": ["openid", "profile", "email"]
        }
      }
    }
  }
}
```

## LinkedIn Developer Portal Setup

1. Open [LinkedIn Developers](https://www.linkedin.com/developers/apps) and create or open your app.
2. Under **Products**, request and enable **Sign In with LinkedIn using OpenID Connect**.
3. Under **Auth → Authorized redirect URLs for your app**, add:

   ```text
   <application.baseURL>/api/auth/sso/callback/linkedin
   ```

## Notes

- **OIDC scopes**: `openid`, `profile`, and `email` require the OpenID Connect product to be enabled on your LinkedIn app.
