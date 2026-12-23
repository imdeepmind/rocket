---
sidebar_position: 1
---

# Introduction

ROSS provides built-in, configuration-driven object storage for model file fields. File bytes are uploaded directly from the client to S3-compatible storage using presigned POST policies, keeping large payloads off the ROSS server process.

Storage is configured under `infrastructure.storage`. The section is optional unless at least one model defines a field with `"type": "file"`.

## Supported engines

| Engine | Identifier | Compatible services |
| --- | --- | --- |
| Amazon S3 | `"s3"` | AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces, LocalStack |

## Configuration

```json
{
  "infrastructure": {
    "database": {
      "engine": "postgres",
      "connection": { "url": "postgresql://user:pass@localhost:5432/app" }
    },
    "storage": {
      "engine": "s3",
      "access": "private",
      "connection": {
        "bucket": "my-app-uploads",
        "region": "us-east-1",
        "accessKeyId": "${AWS_ACCESS_KEY_ID}",
        "secretAccessKey": "${AWS_SECRET_ACCESS_KEY}"
      },
      "presignedUrlExpiresIn": "15m"
    }
  }
}
```

### Configuration reference

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `engine` | `string` | **Yes** | — | Storage engine. Currently `"s3"`. |
| `access` | `"public"` \| `"private"` | **Yes** | — | Bucket-level access mode. Determines whether direct URLs or presigned `GET` URLs are returned. |
| `connection.bucket` | `string` | **Yes** | — | Target S3 bucket name. |
| `connection.region` | `string` | **Yes** | — | AWS region (or dummy region such as `"us-east-1"` for compatible endpoints). |
| `connection.endpoint` | `string` (URI) | No | — | Custom S3-compatible API endpoint (for R2, MinIO, Spaces, LocalStack). |
| `connection.forcePathStyle` | `boolean` | No | `false` | Use path-style addressing (`<endpoint>/<bucket>/<key>`). Set `true` for MinIO and LocalStack. |
| `connection.accessKeyId` | `string` | No | AWS default chain | Explicit AWS access key ID. Omit both key fields to use the AWS SDK default credential chain (env vars, shared profile, IAM/ECS/Lambda role). |
| `connection.secretAccessKey` | `string` | No | AWS default chain | Explicit AWS secret access key. Redacted by `ross config`. |
| `publicBaseUrl` | `string` (URI) | No | Derived URL | Base URL (such as a CDN or custom domain) used to construct public URLs when `access` is `"public"`. Trailing slashes are stripped and key segments are URL-encoded. |
| `presignedUrlExpiresIn` | `string` | No | `"15m"` | Expiry duration for presigned upload and download URLs (`<number><s\|m\|h\|d>`, maximum `"7d"` per AWS S3 SigV4). |

### Public vs. private buckets

The `access` option applies to the entire bucket:

- **`"public"`**: ROSS builds direct URLs without signing. If `publicBaseUrl` is set, URLs use `<publicBaseUrl>/<encodedKey>`. Otherwise, URLs are derived from `connection.endpoint` (respecting `forcePathStyle`) or default to the standard AWS virtual-hosted URL (`https://<bucket>.s3.<region>.amazonaws.com/<encodedKey>`).
- **`"private"`**: ROSS signs `GET` URLs with `presignedUrlExpiresIn` on single-record fetches, `POST` / `PATCH` / `PUT` responses, and the batch `download-url` endpoint. Multi-record list endpoints (`get-all`, `search`, and non-unique `index`) return `url: null` so clients can fetch download URLs on demand.

:::tip[Credentials and IAM roles]

When running on AWS (EC2, ECS, EKS, or Lambda), omit `connection.accessKeyId` and `connection.secretAccessKey`. ROSS delegates credential resolution to the standard AWS SDK default credential chain, matching the [`aws-ses`](../integrations/aws-ses.md) email integration.

:::

### S3-compatible provider examples

#### MinIO / LocalStack (local development)

```json
{
  "infrastructure": {
    "storage": {
      "engine": "s3",
      "access": "public",
      "connection": {
        "bucket": "dev-uploads",
        "region": "us-east-1",
        "endpoint": "http://localhost:9000",
        "forcePathStyle": true,
        "accessKeyId": "minioadmin",
        "secretAccessKey": "minioadmin"
      }
    }
  }
}
```

#### Cloudflare R2 / CDN-backed public bucket

```json
{
  "infrastructure": {
    "storage": {
      "engine": "s3",
      "access": "public",
      "connection": {
        "bucket": "media",
        "region": "auto",
        "endpoint": "https://<account-id>.r2.cloudflarestorage.com",
        "accessKeyId": "${R2_ACCESS_KEY_ID}",
        "secretAccessKey": "${R2_SECRET_ACCESS_KEY}"
      },
      "publicBaseUrl": "https://cdn.example.com"
    }
  }
}
```

## Internal `storage_objects` table

Whenever `infrastructure.storage` is configured, ROSS automatically injects and manages an internal `storage_objects` model in your database schema. Run `ross migrate` after enabling storage so the table is provisioned.

| Column | Type | Description |
| --- | --- | --- |
| `id` | `ulid` (PK) | Opaque file identifier stored in user model columns. |
| `key` | `string` (unique) | Server-generated S3 object key. |
| `model` | `string` | Owning model name. |
| `field` | `string` | Owning `file` field name. |
| `ownerId` | `string` (nullable) | Authenticated user ID (`request.user.id`) when auth is enabled. |
| `contentType` | `string` | Declared MIME type of the upload. |
| `size` | `integer` (nullable) | Declared or verified file size in bytes. |
| `status` | `enum` | Lifecycle state: `"pending"`, `"attached"`, or `"deleted"`. |
| `createdAt` | `datetime` | Creation timestamp of the upload record. |
| `expiresAt` | `datetime` (nullable) | Expiration timestamp for pending presigned uploads. |

Rules for `storage_objects`:

- **Reserved name**: You cannot define a model named `storage_objects` when `infrastructure.storage` is configured.
- **No direct CRUD APIs**: Generic `model.*` routes for `storage_objects` are always disabled regardless of `apis` overrides or whether authentication is enabled.

## Bucket CORS for browser uploads

Because browsers upload files directly to S3 via the presigned POST URL, CORS must be configured on the **S3 bucket itself** (not only in ROSS `application.cors`):

```json
[
  {
    "AllowedOrigins": ["https://app.example.com"],
    "AllowedMethods": ["GET", "POST", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3600
  }
]
```

## Lifecycle overview

1. Client calls `POST /api/<variant>/<model>/<field>/upload-url` to obtain a file `id` and presigned POST policy.
2. Client uploads the file directly to S3 using the returned `upload.url` and `upload.fields`.
3. Client creates or updates the model record by passing the file `id` in the field.
4. ROSS verifies the pending upload record, checks ownership and file metadata via S3 `HeadObject`, marks the record `"attached"`, and persists the model row.
5. Reading the record returns `{ "id", "key", "url" }` according to bucket `access` and endpoint type.
6. Deleting the record or replacing/clearing the field marks the old `storage_objects` record `"deleted"` inside the DB transaction and deletes the S3 object(s) best-effort after commit.

See [File Fields & Storage APIs](./files-and-apis.md) for full request/response formats and validation rules.
