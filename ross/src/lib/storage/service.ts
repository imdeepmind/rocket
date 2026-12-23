import * as path from 'path';

import {FastifyInstance} from 'fastify';

import {INTERNAL_STORAGE_MODEL} from '@/lib/storage/models';

import {
  ModelBody,
  ModelConfig,
  ModelFieldConfig,
  ResolvedAppConfig,
} from '@/interfaces/config';
import {TransactionClient} from '@/interfaces/database';

export const DEFAULT_FILE_MAX_SIZE = 10 * 1024 * 1024; // 10 MiB
export const DEFAULT_OBJECT_PREFIX = 'uploads';

export interface FileResponseObject {
  id: string;
  key: string;
  url: string | null;
}

class StorageHttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'StorageHttpError';
    this.statusCode = statusCode;
  }
}

export function getFileFields(
  model: ModelConfig,
): [string, ModelFieldConfig][] {
  return Object.entries(model.fields).filter(([, f]) => f.type === 'file');
}

export function sanitizeExtension(fileName: string): string {
  const base = path.basename(fileName);
  const ext = path.extname(base).toLowerCase();
  if (/^\.[a-z0-9]{1,10}$/.test(ext)) {
    return ext;
  }
  return '';
}

export function buildObjectKey(
  modelName: string,
  fieldName: string,
  id: string,
  fileName: string,
  prefix?: string,
): string {
  const rawPrefix = prefix ?? DEFAULT_OBJECT_PREFIX;
  const cleanPrefix = rawPrefix
    .split('/')
    .map(segment => segment.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean)
    .join('/');
  const ext = sanitizeExtension(fileName);
  const parts = [cleanPrefix, modelName, fieldName, `${id}${ext}`].filter(
    Boolean,
  );
  return parts.join('/');
}

export function isMimeTypeAllowed(
  contentType: string,
  allowed?: string[],
): boolean {
  if (!allowed || allowed.length === 0) {
    return true;
  }
  const normalized = contentType.split(';')[0].trim().toLowerCase();
  return allowed.some(pattern => {
    const p = pattern.trim().toLowerCase();
    if (p === normalized) {
      return true;
    }
    if (p.endsWith('/*')) {
      const prefix = p.slice(0, -1);
      return normalized.startsWith(prefix);
    }
    return false;
  });
}

function buildInClause(
  count: number,
  startIndex = 1,
): {clause: string; nextIndex: number} {
  const placeholders: string[] = [];
  let idx = startIndex;
  for (let i = 0; i < count; i++) {
    placeholders.push(`$${idx++}`);
  }
  return {clause: placeholders.join(', '), nextIndex: idx};
}

export async function resolveFileUrl(
  app: FastifyInstance,
  config: ResolvedAppConfig,
  key: string,
  presign: boolean,
): Promise<string | null> {
  const storageConfig = config.infrastructure.storage;
  if (!app.storage || !storageConfig) {
    return null;
  }
  if (storageConfig.access === 'public') {
    return app.storage.buildPublicUrl(key);
  }
  if (!presign) {
    return null;
  }
  return app.storage.createPresignedGetUrl(
    key,
    storageConfig.presignedUrlExpiresIn,
  );
}

/**
 * Transform file IDs on returned model rows into `{id, key, url}` objects.
 *
 * Uses a single batched SQL query against `storage_objects`. Only inspects
 * file fields actually present on each row (preserving `secret` filtering).
 */
export async function resolveFileObjectsForRows(
  app: FastifyInstance,
  config: ResolvedAppConfig,
  fileFieldNames: string[],
  rows: Record<string, unknown>[],
  options: {presign: boolean},
): Promise<Record<string, unknown>[]> {
  if (
    fileFieldNames.length === 0 ||
    rows.length === 0 ||
    !app.storage ||
    !config.infrastructure.storage
  ) {
    return rows;
  }

  const ids = new Set<string>();
  for (const row of rows) {
    for (const fieldName of fileFieldNames) {
      if (!(fieldName in row)) continue;
      const value = row[fieldName];
      if (typeof value === 'string' && value.length > 0) {
        ids.add(value);
      }
    }
  }

  if (ids.size === 0) {
    return rows;
  }

  const idList = Array.from(ids);
  const {clause} = buildInClause(idList.length);
  const lookup = await app.db.query<{id: string; key: string}>(
    `SELECT "id", "key" FROM "${INTERNAL_STORAGE_MODEL}" WHERE "id" IN (${clause});`,
    idList,
  );

  const keyById = new Map<string, string>();
  for (const rec of lookup.rows) {
    keyById.set(rec.id, rec.key);
  }

  const urlById = new Map<string, string | null>();
  await Promise.all(
    Array.from(keyById.entries()).map(async ([id, key]) => {
      const url = await resolveFileUrl(app, config, key, options.presign);
      urlById.set(id, url);
    }),
  );

  return rows.map(row => {
    let next: Record<string, unknown> | null = null;
    for (const fieldName of fileFieldNames) {
      if (!(fieldName in row)) continue;
      const value = row[fieldName];
      if (typeof value !== 'string' || value.length === 0) continue;
      const key = keyById.get(value);
      if (!next) {
        next = {...row};
      }
      if (key === undefined) {
        next[fieldName] = null;
      } else {
        next[fieldName] = {
          id: value,
          key,
          url: urlById.get(value) ?? null,
        } satisfies FileResponseObject;
      }
    }
    return next ?? row;
  });
}

interface StorageObjectRow {
  id: string;
  key: string;
  model: string;
  field: string;
  ownerId: string | null;
  contentType: string;
  size: number | null;
  status: string;
}

/**
 * Validate and attach any newly referenced file IDs in a `POST`/`PATCH`/`PUT`
 * body inside the active DB transaction.
 *
 * Skips fields not in `body`, `null` values, and IDs already attached to the
 * row(s) being updated (`existingFileIds`).
 */
export async function validateAndAttachFileFields(
  tx: TransactionClient,
  app: FastifyInstance,
  config: ResolvedAppConfig,
  modelName: string,
  fileFields: [string, ModelFieldConfig][],
  body: ModelBody,
  options: {userId?: string; existingFileIds?: Set<string>} = {},
): Promise<void> {
  if (fileFields.length === 0 || !app.storage) {
    return;
  }

  for (const [fieldName, fieldConfig] of fileFields) {
    if (!(fieldName in body)) {
      continue;
    }
    const rawValue = body[fieldName];
    if (rawValue === null || rawValue === undefined) {
      continue;
    }
    if (typeof rawValue !== 'string' || rawValue.length === 0) {
      throw new StorageHttpError(
        400,
        `Invalid file id for field "${fieldName}"`,
      );
    }
    if (options.existingFileIds?.has(rawValue)) {
      continue;
    }

    const res = await tx.query<StorageObjectRow>(
      `SELECT "id", "key", "model", "field", "ownerId", "contentType", "size", "status" FROM "${INTERNAL_STORAGE_MODEL}" WHERE "id" = $1;`,
      [rawValue],
    );

    const record = res.rows[0];
    if (!record) {
      throw new StorageHttpError(
        400,
        `File "${rawValue}" for field "${fieldName}" was not found`,
      );
    }

    if (record.model !== modelName || record.field !== fieldName) {
      throw new StorageHttpError(
        400,
        `File "${rawValue}" does not belong to ${modelName}.${fieldName}`,
      );
    }

    if (record.status !== 'pending') {
      throw new StorageHttpError(
        400,
        `File "${rawValue}" is not available for attachment (status: ${record.status})`,
      );
    }

    if (
      config.authentication.enabled &&
      record.ownerId !== (options.userId ?? null)
    ) {
      throw new StorageHttpError(
        403,
        `You do not have permission to attach file "${rawValue}"`,
      );
    }

    const head = await app.storage.headObject(record.key);
    if (!head) {
      throw new StorageHttpError(
        400,
        `File "${rawValue}" has not been uploaded to storage yet`,
      );
    }

    const maxSize = fieldConfig.file?.maxSize;
    if (
      maxSize !== undefined &&
      head.contentLength !== undefined &&
      head.contentLength > maxSize
    ) {
      throw new StorageHttpError(
        400,
        `Uploaded file "${rawValue}" exceeds maxSize of ${maxSize} bytes`,
      );
    }

    if (
      fieldConfig.file?.mimeTypes &&
      head.contentType !== undefined &&
      !isMimeTypeAllowed(head.contentType, fieldConfig.file.mimeTypes)
    ) {
      throw new StorageHttpError(
        400,
        `Uploaded file "${rawValue}" has disallowed content type "${head.contentType}"`,
      );
    }

    const updateRes = await tx.query(
      `UPDATE "${INTERNAL_STORAGE_MODEL}" SET "status" = 'attached', "size" = COALESCE($1, "size") WHERE "id" = $2 AND "status" = 'pending';`,
      [head.contentLength ?? null, rawValue],
    );

    if (updateRes.changes !== undefined && updateRes.changes === 0) {
      throw new StorageHttpError(
        400,
        `File "${rawValue}" could not be attached (already used)`,
      );
    }
  }
}

export async function selectFileValuesForWhere(
  tx: TransactionClient,
  modelName: string,
  fileFieldNames: string[],
  whereClause: string,
  whereValues: unknown[],
): Promise<Record<string, unknown>[]> {
  if (fileFieldNames.length === 0) {
    return [];
  }
  const cols = fileFieldNames.map(name => `"${name}"`).join(', ');
  const res = await tx.query<Record<string, unknown>>(
    `SELECT ${cols} FROM "${modelName}" WHERE ${whereClause};`,
    whereValues,
  );
  return res.rows;
}

export async function markFilesDeletedAndGetKeys(
  tx: TransactionClient,
  fileIds: string[],
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(fileIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return [];
  }

  const {clause} = buildInClause(uniqueIds.length);
  const res = await tx.query<{id: string; key: string}>(
    `SELECT "id", "key" FROM "${INTERNAL_STORAGE_MODEL}" WHERE "id" IN (${clause});`,
    uniqueIds,
  );

  const keys = res.rows.map(row => row.key);

  if (keys.length > 0) {
    await tx.query(
      `UPDATE "${INTERNAL_STORAGE_MODEL}" SET "status" = 'deleted' WHERE "id" IN (${clause});`,
      uniqueIds,
    );
  }

  return keys;
}

export async function deleteStorageKeysBestEffort(
  app: FastifyInstance,
  keys: string[],
): Promise<void> {
  if (keys.length === 0 || !app.storage) {
    return;
  }
  try {
    await app.storage.deleteObjects(keys);
  } catch (err) {
    app.log.error(
      {err, keys},
      'Failed to delete S3 object(s) after database commit',
    );
  }
}
