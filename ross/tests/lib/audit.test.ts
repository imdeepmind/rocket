import {FastifyReply, FastifyRequest} from 'fastify';
import {describe, expect, it, vi} from 'vitest';

import {
  AUDIT_LOG_MODEL,
  buildAuditEntry,
  buildAuditLogModel,
  DEFAULT_AUDIT_FIELDS,
  isInjectedAuditModel,
  resolveAuditOperation,
  shouldAuditRequest,
  writeAuditLog,
} from '@/lib/audit';
import {resolveConfig} from '@/lib/config/resolve';
import {getGeneratedApiIdentifiers} from '@/lib/config/route-registry';
import {buildDrizzleSchema} from '@/lib/database/schema';

import {DatabaseQuery} from '@/interfaces/database';

describe('audit models', () => {
  it('builds audit_logs with default APIs enabled across engines', () => {
    const sqliteModel = buildAuditLogModel('sqlite');
    const pgModel = buildAuditLogModel('postgres');
    const mysqlModel = buildAuditLogModel('mysql');

    expect(isInjectedAuditModel(sqliteModel)).toBe(true);
    expect(isInjectedAuditModel({})).toBe(false);
    expect(sqliteModel.disableModelAPIs).toBe(false);
    expect(sqliteModel.timestamps).toBe(false);
    expect(sqliteModel.fields.id.type).toBe('integer');
    expect(sqliteModel.fields.id.primaryKey).toBe(true);
    expect(sqliteModel.fields.id.autoIncrement).toBe(true);
    expect(sqliteModel.fields.path.type).toBe('text');
    expect(sqliteModel.fields.userAgent.type).toBe('text');
    expect(sqliteModel.fields.createdAt.default).toEqual({
      raw: "(datetime('now'))",
    });
    expect(pgModel.fields.createdAt.default).toEqual({raw: 'now()'});
    expect(mysqlModel.fields.createdAt.default).toEqual({
      raw: 'CURRENT_TIMESTAMP',
    });

    expect(
      Object.keys(
        buildDrizzleSchema({[AUDIT_LOG_MODEL]: sqliteModel}, 'sqlite').tables,
      ),
    ).toEqual([AUDIT_LOG_MODEL]);
    expect(
      Object.keys(
        buildDrizzleSchema({[AUDIT_LOG_MODEL]: pgModel}, 'postgres').tables,
      ),
    ).toEqual([AUDIT_LOG_MODEL]);
    expect(
      Object.keys(
        buildDrizzleSchema({[AUDIT_LOG_MODEL]: mysqlModel}, 'mysql').tables,
      ),
    ).toEqual([AUDIT_LOG_MODEL]);
  });

  it('registers default audit_logs API identifiers when enabled', () => {
    const resolved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        data: {models: {}},
        audit: {enabled: true, operations: ['read', 'write']},
      },
      {mode: 'dev'},
    );

    const ids = getGeneratedApiIdentifiers(resolved);
    expect(ids.has('model.v1.audit_logs.unknown.getAll')).toBe(true);
    expect(ids.has('model.v1.audit_logs.unknown.insert')).toBe(true);
    expect(ids.has('model.v1.audit_logs.id.index')).toBe(true);
    expect(ids.has('model.v1.audit_logs.operation.index')).toBe(true);
    expect(ids.has('aggregate.v1.audit_logs.operation.getAggregation')).toBe(
      true,
    );
    expect(ids.has('model.v1.audit_logs.id.edit')).toBe(false);
    expect(ids.has('model.v1.audit_logs.id.delete')).toBe(false);
  });
});

describe('resolveAuditOperation', () => {
  it('maps model operations accurately', () => {
    expect(resolveAuditOperation('GET', 'model.v1.posts.unknown.getAll')).toBe(
      'read',
    );
    expect(resolveAuditOperation('GET', 'model.v1.posts.id.index')).toBe(
      'read',
    );
    expect(resolveAuditOperation('GET', 'model.v1.posts.title.search')).toBe(
      'read',
    );
    expect(resolveAuditOperation('POST', 'model.v1.posts.unknown.insert')).toBe(
      'write',
    );
    expect(resolveAuditOperation('PATCH', 'model.v1.posts.id.edit')).toBe(
      'update',
    );
    expect(resolveAuditOperation('PUT', 'model.v1.posts.id.edit')).toBe(
      'update',
    );
    expect(resolveAuditOperation('DELETE', 'model.v1.posts.id.delete')).toBe(
      'delete',
    );
    expect(resolveAuditOperation('GET', 'model.v1.posts.id.unknownOp')).toBe(
      null,
    );
  });

  it('maps aggregate operations accurately', () => {
    expect(
      resolveAuditOperation('GET', 'aggregate.v1.posts.status.getAggregation'),
    ).toBe('read');
    expect(
      resolveAuditOperation('GET', 'aggregate.v1.posts.status.other'),
    ).toBe(null);
  });

  it('maps custom and auth routes by HTTP method', () => {
    expect(resolveAuditOperation('GET', 'custom.v1.all.unknown.report')).toBe(
      'read',
    );
    expect(resolveAuditOperation('HEAD', 'custom.v1.all.unknown.ping')).toBe(
      'read',
    );
    expect(resolveAuditOperation('POST', 'auth.v1.users.unknown.login')).toBe(
      'write',
    );
    expect(
      resolveAuditOperation('PATCH', 'auth.v1.users.unknown.meUpdate'),
    ).toBe('update');
    expect(
      resolveAuditOperation('DELETE', 'auth.v1.users.unknown.meDelete'),
    ).toBe('delete');
    expect(
      resolveAuditOperation('OPTIONS', 'custom.v1.all.unknown.preflight'),
    ).toBe(null);
  });
});

describe('shouldAuditRequest', () => {
  it('enforces enabled flag, operations list, and read self-audit guard', () => {
    expect(
      shouldAuditRequest(
        {enabled: false},
        'model.v1.posts.unknown.getAll',
        'read',
      ),
    ).toBe(false);

    const audit = {
      enabled: true as const,
      operations: ['read' as const, 'write' as const],
      fields: [...DEFAULT_AUDIT_FIELDS],
    };

    expect(shouldAuditRequest(audit, undefined, 'read')).toBe(false);
    expect(
      shouldAuditRequest(audit, 'model.v1.posts.unknown.getAll', null),
    ).toBe(false);
    expect(
      shouldAuditRequest(audit, 'model.v1.posts.id.delete', 'delete'),
    ).toBe(false);
    expect(
      shouldAuditRequest(audit, 'model.v1.audit_logs.unknown.getAll', 'read'),
    ).toBe(false);
    expect(
      shouldAuditRequest(audit, 'model.v1.audit_logs.unknown.insert', 'write'),
    ).toBe(true);
    expect(
      shouldAuditRequest(audit, 'model.v1.posts.unknown.getAll', 'read'),
    ).toBe(true);
  });
});

describe('buildAuditEntry', () => {
  const baseRequest = {
    method: 'patch',
    url: '/api/v1/posts/id/42?token=secret',
    routeOptions: {url: '/api/v1/posts/id/:id'},
    params: {id: 42},
    ip: '127.0.0.1',
    headers: {
      'user-agent': 'Vitest/1.0',
      authorization: 'Bearer secret-token',
    },
    user: {id: 'u1', email: 'alice@example.com'},
  } as unknown as FastifyRequest;

  const baseReply = {
    statusCode: 200,
    elapsedTime: 12.7,
  } as unknown as FastifyReply;

  it('populates core fields and enabled optional fields without secrets', () => {
    const entry = buildAuditEntry(
      baseRequest,
      baseReply,
      'update',
      'model.v1.posts.id.edit',
      new Set(DEFAULT_AUDIT_FIELDS),
    );

    expect(entry).toEqual({
      operation: 'update',
      method: 'PATCH',
      path: '/api/v1/posts/id/:id',
      statusCode: 200,
      apiIdentifier: 'model.v1.posts.id.edit',
      resource: 'posts',
      resourceId: '42',
      actorId: 'u1',
      actorEmail: 'alice@example.com',
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest/1.0',
      durationMs: 13,
    });
  });

  it('stores null for optional fields excluded from audit.fields', () => {
    const entry = buildAuditEntry(
      baseRequest,
      baseReply,
      'update',
      'model.v1.posts.id.edit',
      new Set(['resource', 'actorId']),
    );

    expect(entry).toEqual({
      operation: 'update',
      method: 'PATCH',
      path: '/api/v1/posts/id/:id',
      statusCode: 200,
      apiIdentifier: null,
      resource: 'posts',
      resourceId: null,
      actorId: 'u1',
      actorEmail: null,
      ipAddress: null,
      userAgent: null,
      durationMs: null,
    });
  });

  it('uses custom endpoint operation name as resource and strips query string when routeOptions.url is absent', () => {
    const req = {
      ...baseRequest,
      routeOptions: {},
      params: null,
      headers: {},
      user: undefined,
    } as unknown as FastifyRequest;

    const entry = buildAuditEntry(
      req,
      baseReply,
      'read',
      'custom.v1.all.unknown.summaryReport',
      new Set(DEFAULT_AUDIT_FIELDS),
    );

    expect(entry.path).toBe('/api/v1/posts/id/42');
    expect(entry.resource).toBe('summaryReport');
    expect(entry.resourceId).toBe(null);
    expect(entry.actorId).toBe(null);
    expect(entry.actorEmail).toBe(null);
    expect(entry.userAgent).toBe(null);
  });

  it('handles unparseable identifiers, missing url/ip, and non-primitive params', () => {
    const req = {
      method: 'GET',
      url: undefined,
      routeOptions: {},
      params: {nested: {id: 1}, empty: null},
      ip: undefined,
      headers: {},
      user: undefined,
    } as unknown as FastifyRequest;

    const entry = buildAuditEntry(
      req,
      baseReply,
      'read',
      'invalid-identifier',
      new Set(DEFAULT_AUDIT_FIELDS),
    );

    expect(entry.path).toBe('');
    expect(entry.resource).toBe(null);
    expect(entry.resourceId).toBe(null);
    expect(entry.ipAddress).toBe(null);

    const noQueryReq = {
      ...req,
      url: '/plain/path',
    } as unknown as FastifyRequest;
    expect(
      buildAuditEntry(
        noQueryReq,
        baseReply,
        'read',
        'invalid-identifier',
        new Set(DEFAULT_AUDIT_FIELDS),
      ).path,
    ).toBe('/plain/path');

    const arrayParamsReq = {
      ...req,
      params: ['x'],
    } as unknown as FastifyRequest;
    expect(
      buildAuditEntry(
        arrayParamsReq,
        baseReply,
        'read',
        'model.v1.posts.id.index',
        new Set(DEFAULT_AUDIT_FIELDS),
      ).resourceId,
    ).toBe(null);
  });
});

describe('writeAuditLog', () => {
  it('executes a parameterized INSERT into audit_logs', async () => {
    const query = vi.fn().mockResolvedValue({changes: 1, rows: []});
    const db = {query} as unknown as DatabaseQuery;

    await writeAuditLog(db, {
      operation: 'write',
      method: 'POST',
      path: '/api/v1/posts/',
      apiIdentifier: 'model.v1.posts.unknown.insert',
      resource: 'posts',
      resourceId: null,
      actorId: 'u1',
      actorEmail: 'alice@example.com',
      statusCode: 201,
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest/1.0',
      durationMs: 5,
    });

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, values] = query.mock.calls[0];
    expect(sql).toContain('INSERT INTO "audit_logs"');
    expect(sql).not.toContain('createdAt');
    expect(values).toEqual([
      'write',
      'POST',
      '/api/v1/posts/',
      'model.v1.posts.unknown.insert',
      'posts',
      null,
      'u1',
      'alice@example.com',
      201,
      '127.0.0.1',
      'Vitest/1.0',
      5,
    ]);
  });
});
