import {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';

import {ResolvedApiPolicy} from '@/lib/config/api';
import {
  buildSecurityArray,
  getResponseStructureSchema,
} from '@/lib/schema/response';
import {buildPreValidation} from '@/lib/server/prevalidation';
import {INTERNAL_STORAGE_MODEL} from '@/lib/storage/models';
import {resolveFileUrl} from '@/lib/storage/service';

import {ResolvedAppConfig} from '@/interfaces/config';

import {capitalizeFirstLetter} from '@/utils/string';

interface DownloadUrlBody {
  ids: string[];
}

export function registerDownloadUrlEndpoint(
  app: FastifyInstance,
  config: ResolvedAppConfig,
  modelName: string,
  fieldName: string,
  variant: string,
  apiIdentifier: string,
  policy: ResolvedApiPolicy,
): void {
  const storageConfig = config.infrastructure.storage!;
  const path = `/${variant}/${modelName}/${fieldName}/download-url`;

  const schema: Record<string, unknown> = {
    summary: `Create download URLs for ${capitalizeFirstLetter(modelName)}.${fieldName}`,
    description: `Resolve attached file IDs to direct public URLs or presigned GET URLs for ${modelName}.${fieldName}`,
    tags: policy.tags,
    body: {
      type: 'object',
      additionalProperties: false,
      required: ['ids'],
      properties: {
        ids: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          uniqueItems: true,
          items: {type: 'string', minLength: 1},
        },
      },
    },
    response: getResponseStructureSchema([200], {
      type: 'object',
      properties: {
        urls: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {type: 'string'},
              key: {type: 'string'},
              url: {type: 'string', nullable: true},
            },
            required: ['id', 'key'],
          },
        },
        expiresIn: {type: 'string', nullable: true},
      },
      required: ['urls'],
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

      const {ids} = request.body as DownloadUrlBody;
      const placeholders = ids.map((_, idx) => `$${idx + 3}`).join(', ');
      const res = await app.db.query<{id: string; key: string}>(
        `SELECT "id", "key" FROM "${INTERNAL_STORAGE_MODEL}" WHERE "model" = $1 AND "field" = $2 AND "status" = 'attached' AND "id" IN (${placeholders});`,
        [modelName, fieldName, ...ids],
      );

      const urls = await Promise.all(
        res.rows.map(async row => ({
          id: row.id,
          key: row.key,
          url: await resolveFileUrl(app, config, row.key, true),
        })),
      );

      return reply.status(200).send(
        app.buildResponse(
          200,
          `Successfully generated download URLs for ${modelName}.${fieldName}`,
          {
            urls,
            expiresIn:
              storageConfig.access === 'private'
                ? storageConfig.presignedUrlExpiresIn
                : null,
          },
        ),
      );
    },
  );
}
