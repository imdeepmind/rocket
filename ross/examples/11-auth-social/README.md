# Social Authentication Example (Google & GitHub)

Demonstrates OAuth 2.0 social sign-in and account linking with Google and GitHub.

## Configuration

[`auth_social_config.json`](./auth_social_config.json):

- **Google OAuth**: Uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with callback URL `http://localhost:3000/api/auth/sso/callback/google`.
- **GitHub OAuth**: Uses `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` with callback URL `http://localhost:3000/api/auth/sso/callback/github`.

Register both callback URLs in your Google Cloud Console and GitHub OAuth App settings before testing.

## Running the Example

```bash
export BETTER_AUTH_SECRET="replace-with-a-32-character-minimum-secret!"
export GOOGLE_CLIENT_ID="your-google-client-id"
export GOOGLE_CLIENT_SECRET="your-google-client-secret"
export GITHUB_CLIENT_ID="your-github-client-id"
export GITHUB_CLIENT_SECRET="your-github-client-secret"

ross migrate -c auth_social_config.json
ross dev -c auth_social_config.json
```

## Testing in the Browser

Because OAuth sign-in relies on an HTTP-only state cookie across redirects, start the flow from a browser (for example, in DevTools Console on `http://localhost:3000`):

```js
// Replace "google" with "github" to test GitHub SSO
const res = await fetch('/api/auth/sso/google', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({
    callbackURL: 'http://localhost:3000/api/auth/me',
    disableRedirect: true,
  }),
});
const {data} = await res.json();
window.location.href = data.url;
```

After completing the provider consent screen, you will be redirected to `/api/auth/me` with your authenticated profile. You can also list linked accounts via `GET /api/auth/accounts`.
