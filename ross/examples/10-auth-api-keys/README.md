# API Key Authentication Example

Demonstrates creating, listing, updating/disabling, and deleting user-scoped API keys, and authenticating API requests via the `x-api-key` header.

## Configuration

[`auth_api_keys_config.json`](./auth_api_keys_config.json):

- **API Key**: `prefix: "ross_"`, `defaultExpiresIn: "30d"`.
- **Protected model**: `notes` (`POST /api/v1/notes/` and `GET /api/v1/notes/` require authentication).

## Running the Example

```bash
export BETTER_AUTH_SECRET="replace-with-a-32-character-minimum-secret!"
export SENDGRID_API_KEY="SG.your-sendgrid-api-key"
ross migrate -c auth_api_keys_config.json
ross dev -c auth_api_keys_config.json
```

## Quick Verification with curl

### 1. Register a user and get a session token

```bash
SESSION_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Key User","email":"keyuser@example.com","password":"password123"}' \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.token)")
```

### 2. Create an API key

```bash
API_KEY_JSON=$(curl -s -X POST http://localhost:3000/api/auth/api-keys \
  -H "Authorization: Bearer $SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"CLI Key"}')

API_KEY=$(echo "$API_KEY_JSON" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.key)")
KEY_ID=$(echo "$API_KEY_JSON" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.id)")
```

### 3. Authenticate with `x-api-key`

```bash
curl -s http://localhost:3000/api/auth/me \
  -H "x-api-key: $API_KEY"

curl -s -X POST http://localhost:3000/api/v1/notes/ \
  -H "x-api-key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"Created with API Key"}'
```

### 4. Disable or delete the key

```bash
curl -s -X PATCH "http://localhost:3000/api/auth/api-keys/$KEY_ID" \
  -H "Authorization: Bearer $SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"enabled":false}'

curl -s -X DELETE "http://localhost:3000/api/auth/api-keys/$KEY_ID" \
  -H "Authorization: Bearer $SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}'
```
