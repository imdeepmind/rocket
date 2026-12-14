---
sidebar_position: 3
---

# GitHub

Configure GitHub OAuth login under `authentication.providers.social.github`. See [Better Auth's GitHub documentation](https://www.better-auth.com/docs/authentication/github) for full provider details.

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

## GitHub OAuth App Setup

1. Open **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Set **Authorization callback URL** to:

   ```text
   <application.baseURL>/api/auth/sso/callback/github
   ```

   For local testing on `http://localhost:3000`, use `http://localhost:3000/api/auth/sso/callback/github`.

## Notes

- **Private emails**: Include `"user:email"` in `scopes` (also requested by Better Auth by default) so ROSS can read verified primary emails from GitHub's `/user/emails` endpoint when a user hides their email publicly.
- **Localhost HTTP**: GitHub permits `http://localhost` callback URLs for local development.
