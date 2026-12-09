---
sidebar_position: 8
---

# GitLab

Configure GitLab OAuth 2.0 login under `authentication.providers.social.gitlab`. See [Better Auth's GitLab documentation](https://www.better-auth.com/docs/authentication/gitlab) for full provider details.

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
        "gitlab": {
          "clientId": "env:GITLAB_CLIENT_ID",
          "clientSecret": "env:GITLAB_CLIENT_SECRET",
          "scopes": ["read_user"]
        }
      }
    }
  }
}
```

## GitLab Application Setup

1. Open **GitLab → User Settings (or Group Settings) → Applications → Add new application**.
2. Set **Redirect URI** to:

   ```text
   <application.baseURL>/api/auth/sso/callback/gitlab
   ```

3. Select the `read_user` scope and ensure **Confidential** is checked.

## Notes

- **Default scopes**: Better Auth requests `read_user` by default.
- **Self-hosted GitLab**: Pass `"issuer": "https://gitlab.company.com"` to point at a self-hosted GitLab instance instead of `https://gitlab.com`.
