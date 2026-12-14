---
sidebar_position: 6
---

# Discord

Configure Discord OAuth 2.0 login under `authentication.providers.social.discord`. See [Better Auth's Discord documentation](https://www.better-auth.com/docs/authentication/discord) for full provider details.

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
        "discord": {
          "clientId": "env:DISCORD_CLIENT_ID",
          "clientSecret": "env:DISCORD_CLIENT_SECRET",
          "scopes": ["identify", "email"]
        }
      }
    }
  }
}
```

## Discord Developer Portal Setup

1. Open [Discord Developer Portal](https://discord.com/developers/applications) and create or select an application.
2. Go to **OAuth2 → Redirects → Add Redirect** and enter:

   ```text
   <application.baseURL>/api/auth/sso/callback/discord
   ```

3. Copy the **Client ID** and **Client Secret** from the **OAuth2** page.

## Notes

- **Default scopes**: Better Auth requests `identify` and `email` by default.
