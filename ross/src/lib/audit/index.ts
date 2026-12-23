import {FastifyReply, FastifyRequest} from 'fastify';

import {parseApiIdentifier} from '@/lib/config/identifier';

import {
  AuditOperation,
  AuditOptionalField,
  ResolvedAuditConfig,
} from '@/interfaces/config';
import {DatabaseQuery} from '@/interfaces/database';

import {AUDIT_LOG_MODEL} from './models';

export interface AuditLogEntry {
  operation: AuditOperation;
  method: string;
  path: string;
  apiIdentifier: string | null;
  resource: string | null;
  resourceId: string | null;
  actorId: string | null;
  actorEmail: string | null;
  statusCode: number;
  ipAddress: string | null;
  userAgent: string | null;
  durationMs: number | null;
}

const MODEL_OPERATION_MAP: Readonly<Record<string, AuditOperation>> = {
  getAll: 'read',
  index: 'read',
  search: 'read',
  insert: 'write',
  edit: 'update',
  delete: 'delete',
};

const HTTP_METHOD_OPERATION_MAP: Readonly<Record<string, AuditOperation>> = {
  GET: 'read',
  HEAD: 'read',
  POST: 'write',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete',
};

/**
 * Map a request's HTTP method and ROSS API identifier to an audit operation.
 * Returns `null` for routes that do not correspond to an auditable operation.
 */
export function resolveAuditOperation(
  method: string,
  apiIdentifier: string,
): AuditOperation | null {
  const parsed = parseApiIdentifier(apiIdentifier);

  if (parsed?.module === 'model') {
    return MODEL_OPERATION_MAP[parsed.operation] ?? null;
  }

  if (parsed?.module === 'aggregate') {
    return parsed.operation === 'getAggregation' ? 'read' : null;
  }

  return HTTP_METHOD_OPERATION_MAP[method.toUpperCase()] ?? null;
}

/**
 * Decide whether a completed request should be recorded in `audit_logs`.
 * Skips read requests targeting `audit_logs` itself to avoid noisy self-logging
 * when viewing audit reports.
 */
export function shouldAuditRequest(
  audit: ResolvedAuditConfig,
  apiIdentifier: string | undefined,
  operation: AuditOperation | null,
): boolean {
  if (!audit.enabled || !apiIdentifier || !operation) {
    return false;
  }

  if (!audit.operations.includes(operation)) {
    return false;
  }

  const parsed = parseApiIdentifier(apiIdentifier);
  if (parsed?.model === AUDIT_LOG_MODEL && operation === 'read') {
    return false;
  }

  return true;
}

function extractResourceId(params: unknown): string | null {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return null;
  }

  for (const value of Object.values(params as Record<string, unknown>)) {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return String(value);
    }
  }

  return null;
}

function extractRoutePath(request: FastifyRequest): string {
  if (request.routeOptions?.url) {
    return request.routeOptions.url;
  }

  const rawUrl = request.url ?? '';
  const queryIndex = rawUrl.indexOf('?');
  return queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
}

/**
 * Build a sanitized audit row containing core fields plus whichever optional
 * fields are enabled in `audit.fields`. Never inspects request/response bodies
 * or authentication headers.
 */
export function buildAuditEntry(
  request: FastifyRequest,
  reply: FastifyReply,
  operation: AuditOperation,
  apiIdentifier: string,
  enabledFields: ReadonlySet<AuditOptionalField>,
): AuditLogEntry {
  const parsed = parseApiIdentifier(apiIdentifier);
  const resource = parsed
    ? parsed.module === 'custom'
      ? parsed.operation
      : parsed.model
    : null;
  const userAgentHeader = request.headers['user-agent'];

  return {
    operation,
    method: request.method.toUpperCase(),
    path: extractRoutePath(request),
    statusCode: reply.statusCode,
    apiIdentifier: enabledFields.has('apiIdentifier') ? apiIdentifier : null,
    resource: enabledFields.has('resource') ? resource : null,
    resourceId: enabledFields.has('resourceId')
      ? extractResourceId(request.params)
      : null,
    actorId: enabledFields.has('actorId') ? (request.user?.id ?? null) : null,
    actorEmail: enabledFields.has('actorEmail')
      ? (request.user?.email ?? null)
      : null,
    ipAddress: enabledFields.has('ipAddress') ? (request.ip ?? null) : null,
    userAgent:
      enabledFields.has('userAgent') && typeof userAgentHeader === 'string'
        ? userAgentHeader
        : null,
    durationMs: enabledFields.has('durationMs')
      ? Math.round(reply.elapsedTime)
      : null,
  };
}

/**
 * Persist a single audit entry using a parameterized `INSERT`. `createdAt` is
 * omitted so each database engine populates its native default timestamp.
 */
export async function writeAuditLog(
  db: DatabaseQuery,
  entry: AuditLogEntry,
): Promise<void> {
  const columns = [
    'operation',
    'method',
    'path',
    'apiIdentifier',
    'resource',
    'resourceId',
    'actorId',
    'actorEmail',
    'statusCode',
    'ipAddress',
    'userAgent',
    'durationMs',
  ] as const;

  const quotedColumns = columns.map(column => `"${column}"`).join(', ');
  const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
  const values = columns.map(column => entry[column]);

  await db.query(
    `INSERT INTO "${AUDIT_LOG_MODEL}" (${quotedColumns}) VALUES (${placeholders});`,
    values,
  );
}

export * from './models';
