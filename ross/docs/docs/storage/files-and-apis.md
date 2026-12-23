---
sidebar_position: 2
---

# File Fields & Storage APIs

With `infrastructure.storage` configured, declare file columns on any model (except `users`) using `"type": "file"`. ROSS automatically provisions storage API endpoints, verifies uploaded files on write, resolves URLs on read, and cleans up objects on delete or replacement.

## Model field configuration

```json
{
  "data": {
    "models": {
      "posts": {
        "fields": {
          "id": { "type": "integer", "primaryKey": true, "autoIncrement": true },
          "title": { "type": "string", "nullable": false, "apis": ["search"] },
          "cover": {
            "type": "file",
            "nullable": true,
            "apis": ["edit", "delete"],
            "file": {
              "maxSize": 5242880,
              "mimeTypes": ["image/png", "image/jpeg", "image/webp"],
              "prefix": "blog-covers"
            }
          }
        }
      }
    }
  }
}
```

### `file` option properties

All properties inside `file` are optional and only allowed when `type` is `"file"`:

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `maxSize` | `integer` | `10485760` (10 MiB) | Maximum allowed file size in bytes. Enforced in both API validation and the S3 presigned POST policy (`content-length-range`). |
| `mimeTypes` | `string[]` | Any MIME type | Allowed MIME types. Supports exact matches (e.g. `"image/png"`) and subtype wildcards (e.g. `"image/*"`). |
| `prefix` | `string` | `"uploads"` | Leading key prefix. ROSS generates keys as `<prefix>/<model>/<field>/<ulid><ext>` using a sanitized extension from `fileName`. |

### Field constraints

- `infrastructure.storage` is required whenever any model defines a `"file"` field.
- `"file"` fields cannot have `primaryKey: true` or `autoIncrement: true`.
- `"file"` fields do not support `query` filters or `aggregations`.
- Allowed `apis` operations on `"file"` fields are `"edit"` and `"delete"` (`"index"` and `"search"` are disallowed).
- `"file"` fields are not currently supported on the `users` model.
- You may set `unique: true` on a `"file"` field if you want a database-level uniqueness constraint on the stored file ID.
- If `secret: true` is set on a `"file"` field, it is stripped from responses unless `bypassSecret: true` is configured on the route policy.

## Generate upload URL

```text
POST /api/<variant>/<model>/<field>/upload-url
```

API identifier: `storage.<variant>.<model>.<field>.uploadUrl`

### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `fileName` | `string` | **Yes** | Original file name (used only to extract a safe lowercase extension). |
| `contentType` | `string` | **Yes** | MIME type of the file to upload. Validated against `file.mimeTypes`. |
| `size` | `integer` | No | Declared file size in bytes (`>= 1`). Validated against `file.maxSize` when provided. |

```json
{
  "fileName": "hero-banner.png",
  "contentType": "image/png",
  "size": 245760
}
```

### Response (`201 Created`)

```json
{
  "code": 201,
  "message": "Successfully generated upload URL for posts.cover",
  "data": {
    "id": "01JABCDEF1234567890GHJKMNP",
    "key": "blog-covers/posts/cover/01JABCDEF1234567890GHJKMNP.png",
    "expiresIn": "15m",
    "upload": {
      "url": "https://my-app-uploads.s3.us-east-1.amazonaws.com",
      "fields": {
        "Content-Type": "image/png",
        "key": "blog-covers/posts/cover/01JABCDEF1234567890GHJKMNP.png",
        "Policy": "<base64-policy>",
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": "<credential>",
        "X-Amz-Date": "<timestamp>",
        "X-Amz-Signature": "<signature>"
      }
    }
  }
}
```

### Uploading directly to S3

Send a `multipart/form-data` `POST` request to `upload.url`, appending every entry from `upload.fields` **before** the `file` field:

```typescript
const formData = new FormData();
for (const [field, value] of Object.entries(data.upload.fields)) {
  formData.append(field, value);
}
formData.append('file', file);

const uploadResponse = await fetch(data.upload.url, {
  method: 'POST',
  body: formData,
});
```

ROSS uses presigned POST policies so S3 enforces both `Content-Type` and `["content-length-range", 1, maxSize]` on the upload itself.

## Attach a file to a model record

After the upload succeeds, pass the returned `id` as the field value when calling `POST`, `PATCH`, or `PUT` on the model:

```json
{
  "title": "Launching S3 Support",
  "cover": "01JABCDEF1234567890GHJKMNP"
}
```

When a new file ID is submitted, ROSS verifies that:

1. A matching record exists in `storage_objects`.
2. Its `model` and `field` match the target endpoint.
3. Its `status` is `"pending"`.
4. When `authentication.enabled` is `true`, its `ownerId` matches `request.user.id`.
5. The object exists in S3 (via `HeadObject`) and its actual `ContentLength` and `ContentType` satisfy the field's `maxSize` and `mimeTypes` constraints.

Once verified, ROSS marks the `storage_objects` record as `"attached"` and updates `size` from S3 metadata. On `PATCH` / `PUT`, keeping the same file ID skips re-validation and does not delete the object.

## Reading file fields

On API responses, every non-null public `"file"` field is returned as an object:

```json
{
  "id": "01JABCDEF1234567890GHJKMNP",
  "key": "blog-covers/posts/cover/01JABCDEF1234567890GHJKMNP.png",
  "url": "https://..."
}
```

How `url` is populated depends on `infrastructure.storage.access` and the endpoint:

| Endpoint | `access: "public"` | `access: "private"` |
| --- | --- | --- |
| `GET /api/<variant>/<model>/<uniqueField>/:val` | Direct URL | Presigned `GET` URL |
| `POST /api/<variant>/<model>/` | Direct URL | Presigned `GET` URL |
| `PATCH` / `PUT /api/<variant>/<model>/<field>/:val` | Direct URL | Presigned `GET` URL |
| `GET /api/<variant>/<model>/` (`get-all`) | Direct URL | `null` |
| `GET /api/<variant>/<model>/search/<field>` | Direct URL | `null` |
| `GET /api/<variant>/<model>/<nonUniqueField>/:val` | Direct URL | `null` |

## Generate download URLs (batch)

```text
POST /api/<variant>/<model>/<field>/download-url
```

API identifier: `storage.<variant>.<model>.<field>.downloadUrl`

Use this endpoint to resolve file IDs returned by list endpoints (`get-all`, `search`, non-unique `index`) when using a private bucket. Only `"attached"` records belonging to the target `<model>.<field>` are returned.

### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `ids` | `string[]` | **Yes** | Between 1 and 100 unique file IDs. |

```json
{
  "ids": ["01JABCDEF1234567890GHJKMNP", "01JABCDEF1234567890GHJKMNQ"]
}
```

### Response (`200 OK`)

```json
{
  "code": 200,
  "message": "Successfully generated download URLs for posts.cover",
  "data": {
    "urls": [
      {
        "id": "01JABCDEF1234567890GHJKMNP",
        "key": "blog-covers/posts/cover/01JABCDEF1234567890GHJKMNP.png",
        "url": "https://my-app-uploads.s3.us-east-1.amazonaws.com/..."
      }
    ],
    "expiresIn": "15m"
  }
}
```

For public buckets, `url` is the direct public URL and `expiresIn` is `null`.

## Automatic deletion and replacement

- **`DELETE /api/<variant>/<model>/<field>/:val`**: ROSS selects referenced file IDs before deleting rows, marks them `"deleted"` in `storage_objects` inside the same DB transaction, commits the transaction, and then calls S3 `DeleteObjects` (batched up to 1,000 keys per request) on a best-effort basis.
- **`PATCH` / `PUT /api/<variant>/<model>/<field>/:val`**:
  - Omitting the field leaves the file untouched.
  - Setting a nullable file field to `null` clears the column and deletes the previous object.
  - Replacing the field with a new file ID attaches the new file and deletes the previous object.
  - Submitting the unchanged file ID keeps the existing object.

S3 deletion errors after a committed DB transaction are logged and do not fail the HTTP response.

## Route policies and customization

Storage endpoints follow the standard ROSS [`apis` policy system](../apis.md):

```json
{
  "apis": {
    "storage.v1.posts.cover.uploadUrl": {
      "authorization": true,
      "roles": ["author", "admin"],
      "tags": ["Media"]
    },
    "storage.v1.posts.cover.downloadUrl": {
      "authorization": true,
      "roles": ["member", "author", "admin"]
    }
  }
}
```

- When `authentication.enabled` is `true`, both `uploadUrl` and `downloadUrl` require authentication by default.
- Setting `disableModelAPIs: true` on a model also disables its storage routes.
- Both endpoints support `apiVariants`, `roles`, `tags`, and `webhooks`.
