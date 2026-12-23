import {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {ulid} from 'ulid';

import {ResolvedApiPolicy} from '@/lib/config/api';
import {
  buildSecurityArray,
  getResponseStructureSchema,
} from '@/lib/schema/response';
import {buildPreValidation} from '@/lib/server/prevalidation';
import {INTERNAL_STORAGE_MODEL} from '@/lib/storage/models';
import {
  buildObjectKey,
  DEFAULT_FILE_MAX_SIZE,
  isMimeTypeAllowed,
} from '@/lib/storage/service';

import {ModelFieldConfig, ResolvedAppConfig} from '@/interfaces/config';

import {parseDuration} from '@/utils/duration';
import {capitalizeFirstLetter} from '@/utils/string';

interface UploadUrlBody {
  fileName: string;
  contentType: string;
  size?: number;
}

export function registerUploadUrlEndpoint(
  app: FastifyInstance,
  config: ResolvedAppConfig,
  modelName: string,
  fieldName: string,
  field: ModelFieldConfig,
  variant: string,
  apiIdentifier: string,
  policy: ResolvedApiPolicy,
): void {
  const storageConfig = config.infrastructure.storage!;
  const maxSize = field.file?.maxSize ?? DEFAULT_FILE_MAX_SIZE;
  const expiresIn = storageConfig.presignedUrlExpiresIn;
  const path = `/${variant}/${modelName}/${fieldName}/upload-url`;

  const schema: Record<string, unknown> = {
    summary: `Create presigned upload URL for ${capitalizeFirstLetter(modelName)}.${fieldName}`,
    description: `Generate a presigned POST policy to upload a file directly to storage for ${modelName}.${fieldName}`,
    tags: policy.tags,
    body: {
      type: 'object',
      additionalProperties: false,
      required: ['fileName', 'contentType'],
      properties: {
        fileName: {type: 'string', minLength: 1},
        contentType: {type: 'string', minLength: 1},
        size: {type: 'integer', minimum: 1},
      },
    },
    response: getResponseStructureSchema([201], {
      type: 'object',
      properties: {
        id: {type: 'string'},
        key: {type: 'string'},
        expiresIn: {type: 'string'},
        upload: {
          type: 'object',
          properties: {
            url: {type: 'string'},
            fields: {
              type: 'object',
              additionalProperties: {type: 'string'},
            },
          },
          required: ['url', 'fields'],
        },
      },
      required: ['id', 'key', 'expiresIn', 'upload'],
    }),
  };

  const security = buildSecurityArray(config, policy.authorization);
  if (security.length > 0) {
    schema.security = security;
  }

  app.post(
    path,
    {
      schema,
      config: {apiIdentifier},
      preValidation: buildPreValidation(
        app,
        config,
        policy.authorization,
        policy.roles,
      ),
      preHandler: async request => {
        await app.callWebhook('request', request, null);
      },
      onSend: async (request, _, payload) => {
        await app.callWebhook('response', request, payload);
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!app.storage) {
        return reply
          .status(503)
          .send(app.buildResponse(503, 'Storage is not configured', null));
      }

      const {fileName, contentType, size} = request.body as UploadUrlBody;

      if (!isMimeTypeAllowed(contentType, field.file?.mimeTypes)) {
        return reply
          .status(400)
          .send(
            app.buildResponse(
              400,
              `Content type "${contentType}" is not allowed for ${modelName}.${fieldName}`,
              null,
            ),
          );
      }

      if (size !== undefined && size > maxSize) {
        return reply
          .status(400)
          .send(
            app.buildResponse(
              400,
              `File size ${size} exceeds maximum allowed size of ${maxSize} bytes`,
              null,
            ),
          );
      }

      const id = ulid();
      const key = buildObjectKey(
        modelName,
        fieldName,
        id,
        fileName,
        field.file?.prefix,
      );

      const upload = await app.storage.createPresignedPost({
        key,
        contentType,
        maxSize,
        expiresIn,
      });

      const now = new Date();
      const expiresAt = new Date(now.getTime() + parseDuration(expiresIn));
      const ownerId = request.user?.id ?? null;

      await app.db.query(
        `INSERT INTO "${INTERNAL_STORAGE_MODEL}" ("id", "key", "model", "field", "ownerId", "contentType", "size", "status", "createdAt", "expiresAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          id,
          key,
          modelName,
          fieldName,
          ownerId,
          contentType,
          size ?? null,
          'pending',
          now.toISOString(),
          expiresAt.toISOString(),
        ],
      );

      return reply.status(201).send(
        app.buildResponse(
          201,
          `Successfully generated upload URL for ${modelName}.${fieldName}`,
          {
            id,
            key,
            expiresIn,
            upload,
          },
        ),
      );
    },
  );
}
