---
sidebar_position: 10
---

# Slack

Configure Slack Sign in with Slack (OIDC) under `authentication.providers.social.slack`. See [Better Auth's Slack documentation](https://www.better-auth.com/docs/authentication/slack) for full provider details.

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
      "social": {
        "slack": {
          "clientId": "env:SLACK_CLIENT_ID",
          "clientSecret": "env:SLACK_CLIENT_SECRET",
          "scopes": ["openid", "email", "profile"]
        }
      }
    }
  }
}
```

## Slack App Setup

1. Open [Slack API Apps](https://api.slack.com/apps) and create an app.
2. Under **OAuth & Permissions → Redirect URLs**, add:

   ```text
   <application.baseURL>/api/auth/sso/callback/slack
   ```

3. Under **User Token Scopes** (or OpenID scopes), include `openid`, `email`, and `profile`.

## Notes

- **HTTPS requirement**: Slack requires `https:` redirect URLs even during local development (use an HTTPS tunnel such as Cloudflare Tunnel or ngrok and set `application.baseURL` to that `https:` URL).
