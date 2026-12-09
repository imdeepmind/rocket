---
sidebar_position: 11
---

# Twitter / X

Configure X (Twitter) OAuth 2.0 login under `authentication.providers.social.twitter`. See [Better Auth's Twitter documentation](https://www.better-auth.com/docs/authentication/twitter) for full provider details.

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
        "twitter": {
          "clientId": "env:TWITTER_CLIENT_ID",
          "clientSecret": "env:TWITTER_CLIENT_SECRET",
          "scopes": ["users.read", "tweet.read", "offline.access", "users.email"]
        }
      }
    }
  }
}
```

## X Developer Portal Setup

1. Open the [X Developer Portal](https://developer.x.com/) and navigate to your app's **User authentication settings**.
2. Enable **OAuth 2.0** (Confidential client) and set **Callback URI / Redirect URL** to:

   ```text
   <application.baseURL>/api/auth/sso/callback/twitter
   ```

## Notes

- **Email access**: X only returns email addresses if the `users.email` permission is enabled in your X Developer app settings and `"users.email"` is included in `scopes`.
