import {FastifyInstance} from 'fastify';

import {getApiRouteTargets} from '@/lib/config/api';
import {INTERNAL_STORAGE_MODEL} from '@/lib/storage/models';
import {getFileFields} from '@/lib/storage/service';

import {registerDownloadUrlEndpoint} from '@/routes/storage/download-url';
import {registerUploadUrlEndpoint} from '@/routes/storage/upload-url';

import {ResolvedAppConfig} from '@/interfaces/config';

export function registerStorageRoutes(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  if (!config.infrastructure.storage) {
    return;
  }

  for (const [modelName, model] of Object.entries(config.data.models)) {
    if (modelName === INTERNAL_STORAGE_MODEL) {
      continue;
    }

    const fileFields = getFileFields(model);
    if (fileFields.length === 0) {
      continue;
    }

    for (const [fieldName, field] of fileFields) {
      const uploadTargets = getApiRouteTargets(
        config,
        'storage',
        modelName,
        fieldName,
        'uploadUrl',
      );
      for (const {identifier, variant, policy} of uploadTargets) {
        registerUploadUrlEndpoint(
          app,
          config,
          modelName,
          fieldName,
          field,
          variant,
          identifier,
          policy,
        );
      }

      const downloadTargets = getApiRouteTargets(
        config,
        'storage',
        modelName,
        fieldName,
        'downloadUrl',
      );
      for (const {identifier, variant, policy} of downloadTargets) {
        registerDownloadUrlEndpoint(
          app,
          config,
          modelName,
          fieldName,
          variant,
          identifier,
          policy,
        );
      }
    }
  }
}
