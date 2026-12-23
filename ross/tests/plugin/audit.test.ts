import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import Fastify, {FastifyReply, FastifyRequest} from 'fastify';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import migrateDatabase from '@/migrator';
import auditPlugin from '@/plugin/audit';
import {startServer} from '@/server';

import {resolveAndValidateConfig} from '@/lib/config/pipeline';
import {resolveConfig} from '@/lib/config/resolve';

import {AppConfigInput} from '@/interfaces/config';

vi.unmock('better-sqlite3');

describe('audit plugin', () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ross-audit-'));
    dbPath = path.join(tmpDir, 'audit.db');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, {recursive: true, force: true});
    vi.restoreAllMocks();
  });

  it('decorates fastify with logAudit and returns early when disabled or missing db/identifier', async () => {
    const app = Fastify();
    app.appConfig = resolveConfig(
      {
        application: {name: 'test', logLevel: 'silent'},
        data: {models: {}},
        audit: {enabled: false},
      },
      {mode: 'dev'},
    );
    await app.register(auditPlugin);
    await app.ready();

    expect(app.hasDecorator('logAudit')).toBe(true);
    const req = {
      method: 'GET',
      url: '/api/v1/items/',
      routeOptions: {config: {}},
      headers: {},
    } as unknown as FastifyRequest;
    const reply = {statusCode: 200, elapsedTime: 1} as unknown as FastifyReply;

    // audit disabled
    await expect(app.logAudit(req, reply)).resolves.toBeUndefined();

    // audit enabled but no db
    app.appConfig = resolveConfig(
      {
        application: {name: 'test', logLevel: 'silent'},
        data: {models: {}},
        audit: {enabled: true, operations: ['read']},
      },
      {mode: 'dev'},
    );
    await expect(app.logAudit(req, reply)).resolves.toBeUndefined();

    // audit enabled with db but missing apiIdentifier
    const query = vi.fn();
    app.db = {query} as unknown as typeof app.db;
    await expect(app.logAudit(req, reply)).resolves.toBeUndefined();
    expect(query).not.toHaveBeenCalled();

    await app.close();
  });

  it('logs enabled operations, skips disabled/health/self-read, and keeps default audit_logs APIs working', async () => {
    const rawConfig: AppConfigInput = {
      application: {
        name: 'Audit Test',
        baseURL: 'http://localhost:3000',
        logLevel: 'silent',
      },
      infrastructure: {
        database: {
          engine: 'sqlite',
          connection: {url: dbPath},
        },
      },
      data: {
        models: {
          items: {
            fields: {
              id: {
                type: 'integer',
                primaryKey: true,
                autoIncrement: true,
                nullable: false,
                apis: ['index', 'edit', 'delete'],
              },
              name: {
                type: 'string',
                nullable: false,
                apis: ['search'],
                query: ['eq'],
              },
            },
          },
        },
      },
      audit: {
        enabled: true,
        operations: ['read', 'write', 'update', 'delete'],
        fields: ['apiIdentifier', 'resource', 'resourceId', 'ipAddress'],
      },
    };

    const resolved = resolveAndValidateConfig(rawConfig, 'dev');
    await migrateDatabase(resolved, {force: true, interactive: false});

    const {app} = await startServer(resolved);
    try {
      // Health check should not be audited
      await app.inject({method: 'GET', url: '/api/health'});

      // Write
      const postRes = await app.inject({
        method: 'POST',
        url: '/api/v1/items/',
        payload: {name: 'widget'},
      });
      expect(postRes.statusCode).toBe(201);

      // Read
      const getRes = await app.inject({method: 'GET', url: '/api/v1/items/'});
      expect(getRes.statusCode).toBe(200);

      // Update
      const patchRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/items/id/1',
        payload: {name: 'updated-widget'},
      });
      expect(patchRes.statusCode).toBe(200);

      // Failing read (validation error 400)
      const badRes = await app.inject({
        method: 'GET',
        url: '/api/v1/items/id/not-a-number',
      });
      expect(badRes.statusCode).toBe(400);

      // Delete
      const delRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/items/id/1',
      });
      expect(delRes.statusCode).toBe(204);

      // Read audit_logs (should NOT self-log this read)
      const logsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/audit_logs/',
      });
      expect(logsRes.statusCode).toBe(200);
      const logs = logsRes.json().data.data as Array<Record<string, unknown>>;

      expect(logs).toHaveLength(5);
      expect(logs.map(l => [l.operation, l.statusCode, l.resource])).toEqual([
        ['write', 201, 'items'],
        ['read', 200, 'items'],
        ['update', 200, 'items'],
        ['read', 400, 'items'],
        ['delete', 204, 'items'],
      ]);
      // Verify actual stored DB values (raw NULLs, populated fields)
      const dbLogs = await app.db.query<Record<string, unknown>>(
        'SELECT * FROM "audit_logs" ORDER BY "id" ASC',
      );
      expect(dbLogs.rows[0].userAgent).toBeNull();
      expect(dbLogs.rows[0].durationMs).toBeNull();
      expect(dbLogs.rows[0].actorId).toBeNull();
      expect(dbLogs.rows[0].actorEmail).toBeNull();
      // Included optional fields should be populated
      expect(dbLogs.rows[0].apiIdentifier).toBe(
        'model.v1.items.unknown.insert',
      );
      expect(dbLogs.rows[2].resourceId).toBe('1');
      expect(dbLogs.rows[0].ipAddress).toBeTruthy();

      // Default POST /api/v1/audit_logs/ works with autoIncrement integer PK
      const manualLogRes = await app.inject({
        method: 'POST',
        url: '/api/v1/audit_logs/',
        payload: {
          operation: 'write',
          method: 'POST',
          path: '/custom/manual',
          statusCode: 201,
        },
      });
      expect(manualLogRes.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it('catches and logs audit DB write failures without throwing', async () => {
    const app = Fastify({logger: false});
    const errorSpy = vi.spyOn(app.log, 'error').mockImplementation(() => {});
    app.appConfig = resolveConfig(
      {
        application: {name: 'test', logLevel: 'silent'},
        data: {models: {}},
        audit: {enabled: true, operations: ['write']},
      },
      {mode: 'dev'},
    );
    app.db = {
      query: vi.fn().mockRejectedValue(new Error('db write failed')),
    } as unknown as typeof app.db;

    await app.register(auditPlugin);
    await app.ready();

    const request = {
      method: 'POST',
      url: '/api/v1/items/',
      routeOptions: {
        url: '/api/v1/items/',
        config: {apiIdentifier: 'model.v1.items.unknown.insert'},
      },
      headers: {},
      ip: '127.0.0.1',
    } as unknown as FastifyRequest;
    const reply = {statusCode: 201, elapsedTime: 4} as unknown as FastifyReply;

    await expect(app.logAudit(request, reply)).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('does not log operations excluded from audit.operations', async () => {
    const rawConfig: AppConfigInput = {
      application: {
        name: 'Audit Filter Test',
        baseURL: 'http://localhost:3000',
        logLevel: 'silent',
      },
      infrastructure: {
        database: {engine: 'sqlite', connection: {url: dbPath}},
      },
      data: {
        models: {
          items: {
            fields: {
              id: {
                type: 'integer',
                primaryKey: true,
                autoIncrement: true,
                nullable: false,
              },
              name: {type: 'string', nullable: false},
            },
          },
        },
      },
      audit: {
        enabled: true,
        operations: ['write'],
      },
    };

    const resolved = resolveAndValidateConfig(rawConfig, 'dev');
    await migrateDatabase(resolved, {force: true, interactive: false});

    const {app} = await startServer(resolved);
    try {
      await app.inject({method: 'GET', url: '/api/v1/items/'});
      await app.inject({
        method: 'POST',
        url: '/api/v1/items/',
        payload: {name: 'only-this'},
      });

      const logsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/audit_logs/',
      });
      const logs = logsRes.json().data.data as Array<Record<string, unknown>>;
      expect(logs).toHaveLength(1);
      expect(logs[0].operation).toBe('write');
    } finally {
      await app.close();
    }
  });
});
