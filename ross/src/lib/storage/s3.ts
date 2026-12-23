import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {createPresignedPost as awsCreatePresignedPost} from '@aws-sdk/s3-presigned-post';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';

import {ResolvedStorageConfig} from '@/interfaces/config';
import {IStorage} from '@/interfaces/storage';

import {parseDuration} from '@/utils/duration';

function encodeObjectKey(key: string): string {
  return encodeURIComponent(key).replace(/%2F/g, '/');
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const e = err as {
    name?: string;
    Code?: string;
    $metadata?: {httpStatusCode?: number};
  };
  return (
    e.name === 'NotFound' ||
    e.name === 'NoSuchKey' ||
    e.Code === 'NotFound' ||
    e.Code === 'NoSuchKey' ||
    e.$metadata?.httpStatusCode === 404
  );
}

export function createS3Storage(config: ResolvedStorageConfig): IStorage {
  const {connection, publicBaseUrl} = config;

  const client = new S3Client({
    region: connection.region,
    ...(connection.endpoint ? {endpoint: connection.endpoint} : {}),
    ...(connection.forcePathStyle ? {forcePathStyle: true} : {}),
    ...(connection.accessKeyId && connection.secretAccessKey
      ? {
          credentials: {
            accessKeyId: connection.accessKeyId,
            secretAccessKey: connection.secretAccessKey,
          },
        }
      : {}),
  });

  return {
    async createPresignedPost(params) {
      const expiresInMs = parseDuration(params.expiresIn);
      const {url, fields} = await awsCreatePresignedPost(client, {
        Bucket: connection.bucket,
        Key: params.key,
        Conditions: [
          ['content-length-range', 1, params.maxSize],
          ['eq', '$Content-Type', params.contentType],
        ],
        Fields: {
          'Content-Type': params.contentType,
        },
        Expires: Math.floor(expiresInMs / 1000),
      });
      return {url, fields};
    },

    async createPresignedGetUrl(key, expiresIn) {
      const expiresInMs = parseDuration(expiresIn);
      const command = new GetObjectCommand({
        Bucket: connection.bucket,
        Key: key,
      });
      return getSignedUrl(client, command, {
        expiresIn: Math.floor(expiresInMs / 1000),
      });
    },

    async headObject(key) {
      try {
        const res = await client.send(
          new HeadObjectCommand({
            Bucket: connection.bucket,
            Key: key,
          }),
        );
        return {
          contentLength: res.ContentLength,
          contentType: res.ContentType,
        };
      } catch (err) {
        if (isNotFoundError(err)) {
          return null;
        }
        throw err;
      }
    },

    async deleteObjects(keys) {
      if (keys.length === 0) return;

      const failedKeys: string[] = [];

      // Batch delete up to 1000 keys at a time
      for (let i = 0; i < keys.length; i += 1000) {
        const batch = keys.slice(i, i + 1000);
        const res = await client.send(
          new DeleteObjectsCommand({
            Bucket: connection.bucket,
            Delete: {
              Objects: batch.map(key => ({Key: key})),
              Quiet: true,
            },
          }),
        );
        if (res.Errors && res.Errors.length > 0) {
          for (const err of res.Errors) {
            failedKeys.push(`${err.Key ?? 'unknown'} (${err.Code ?? 'Error'})`);
          }
        }
      }

      if (failedKeys.length > 0) {
        throw new Error(
          `Failed to delete S3 object(s): ${failedKeys.join(', ')}`,
        );
      }
    },

    buildPublicUrl(key) {
      const encoded = encodeObjectKey(key);
      if (publicBaseUrl) {
        const base = publicBaseUrl.replace(/\/+$/, '');
        return `${base}/${encoded}`;
      }
      if (connection.endpoint) {
        const endpoint = connection.endpoint.replace(/\/+$/, '');
        if (connection.forcePathStyle) {
          return `${endpoint}/${connection.bucket}/${encoded}`;
        }
        const parsed = new URL(endpoint);
        parsed.hostname = `${connection.bucket}.${parsed.hostname}`;
        const base = parsed.toString().replace(/\/+$/, '');
        return `${base}/${encoded}`;
      }
      // Virtual-hosted AWS S3 URL
      return `https://${connection.bucket}.s3.${connection.region}.amazonaws.com/${encoded}`;
    },

    async destroy() {
      client.destroy();
    },
  };
}
