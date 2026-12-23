import Fastify, {FastifyInstance} from 'fastify';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import authPlugin from '@/plugin/auth';
import databasePlugin from '@/plugin/database';
import responsePlugin from '@/plugin/response';
import sspPlugin from '@/plugin/ssp';
import storagePlugin from '@/plugin/storage';
import webhookPlugin from '@/plugin/webhook';

import {resolveConfig} from '@/lib/config/resolve';
import {
  registerErrorHandler,
  registerNotFoundHandler,
} from '@/lib/server/error-handler';
import {createS3Storage} from '@/lib/storage/s3';

import {registerRoutes} from '@/routes';

import {ModelConfig} from '@/interfaces/config';
import {IStorage} from '@/interfaces/storage';

import {pgClientQueryMock, pgQueryMock} from '@tests/helpers/db-mocks';
import {pgConfig} from '@tests/helpers/test-app';

vi.mock('@/lib/storage/s3', () => ({
  createS3Storage: vi.fn(),
}));

function makeMockStorage(): IStorage {
  return {
    createPresignedPost: vi.fn().mockResolvedValue({
      url: 'https://my-bucket.s3.amazonaws.com',
      fields: {key: 'uploads/posts/cover/test.png'},
    }),
    createPresignedGetUrl: vi
      .fn()
      .mockImplementation(async (key: string) => `https://signed/${key}`),
    headObject: vi
      .fn()
      .mockResolvedValue({contentLength: 500, contentType: 'image/png'}),
    deleteObjects: vi.fn().mockResolvedValue(undefined),
    buildPublicUrl: vi
      .fn()
      .mockImplementation((key: string) => `https://cdn.example.com/${key}`),
    destroy: vi.fn().mockResolvedValue(undefined),
  };
}

const postsModel: Record<string, ModelConfig> = {
  tags: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        autoIncrement: true,
        apis: ['edit'],
      },
      name: {type: 'string'},
    },
  },
  posts: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        autoIncrement: true,
        apis: ['edit'],
      },
      title: {type: 'string', apis: ['search']},
      authorId: {type: 'integer', apis: ['index']},
      cover: {
        type: 'file',
        nullable: true,
        apis: ['edit', 'delete'],
        file: {maxSize: 1024, mimeTypes: ['image/png', 'image/jpeg']},
      },
      attachment: {
        type: 'file',
        nullable: true,
      },
    },
  },
};

async function createStorageApp(
  access: 'public' | 'private',
  mockStorage: IStorage,
  authEnabled = false,
): Promise<FastifyInstance> {
  vi.mocked(createS3Storage).mockReturnValue(mockStorage);

  const appConfig = resolveConfig(
    {
      application: {name: 'Storage Test', logLevel: 'error'},
      docs: {
        openapi: {
          enabled: false,
          path: '/docs',
          info: {title: 'Test', version: '1.0.0'},
        },
      },
      infrastructure: {
        database: pgConfig,
        storage: {
          engine: 's3',
          access,
          connection: {bucket: 'my-bucket', region: 'us-east-1'},
          ...(access === 'public'
            ? {publicBaseUrl: 'https://cdn.example.com'}
            : {}),
        },
      },
      authentication: authEnabled
        ? {enabled: true, secret: 'a'.repeat(32)}
        : {enabled: false},
      data: {models: postsModel},
    },
    {mode: 'dev'},
  );

  const app = Fastify();
  app.appConfig = appConfig;
  registerErrorHandler(app);
  registerNotFoundHandler(app);

  await app.register(databasePlugin);
  await app.register(storagePlugin);
  await app.register(responsePlugin);
  await app.register(sspPlugin);
  await app.register(webhookPlugin);
  await app.register(authPlugin);
  registerRoutes(app, appConfig);
  await app.ready();
  return app;
}

describe('storage routes and model integration', () => {
  let app: FastifyInstance;
  let storage: IStorage;

  beforeEach(() => {
    vi.clearAllMocks();
    pgQueryMock.mockReset();
    pgClientQueryMock.mockReset();
    pgQueryMock.mockResolvedValue({rows: []});
    pgClientQueryMock.mockResolvedValue({rows: []});
    storage = makeMockStorage();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('POST upload-url validates mimeTypes/maxSize, inserts pending row, and returns presigned POST', async () => {
    app = await createStorageApp('private', storage);

    const badMime = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/upload-url',
      payload: {fileName: 'doc.pdf', contentType: 'application/pdf', size: 100},
    });
    expect(badMime.statusCode).toBe(400);

    const tooBig = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/upload-url',
      payload: {fileName: 'pic.png', contentType: 'image/png', size: 9999},
    });
    expect(tooBig.statusCode).toBe(400);

    const ok = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/upload-url',
      payload: {fileName: 'pic.png', contentType: 'image/png', size: 500},
    });
    expect(ok.statusCode).toBe(201);
    const body = ok.json();
    expect(body.data.id).toBeTruthy();
    expect(body.data.key).toMatch(/^uploads\/posts\/cover\/.+\.png$/);
    expect(body.data.upload.url).toBe('https://my-bucket.s3.amazonaws.com');
    expect(pgQueryMock).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "storage_objects"'),
      expect.arrayContaining(['posts', 'cover', 'image/png', 500, 'pending']),
    );

    const noSize = await app.inject({
      method: 'POST',
      url: '/v1/posts/attachment/upload-url',
      payload: {fileName: 'note.txt', contentType: 'text/plain'},
    });
    expect(noSize.statusCode).toBe(201);
  });

  it('POST download-url resolves attached file IDs for private and public buckets', async () => {
    app = await createStorageApp('private', storage);
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const res = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/download-url',
      payload: {ids: ['f1']},
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({
      urls: [
        {
          id: 'f1',
          key: 'uploads/posts/cover/f1.png',
          url: 'https://signed/uploads/posts/cover/f1.png',
        },
      ],
      expiresIn: '15m',
    });

    await app.close();
    app = await createStorageApp('public', storage);
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const pubRes = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/download-url',
      payload: {ids: ['f1']},
    });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.json().data).toEqual({
      urls: [
        {
          id: 'f1',
          key: 'uploads/posts/cover/f1.png',
          url: 'https://cdn.example.com/uploads/posts/cover/f1.png',
        },
      ],
      expiresIn: null,
    });
  });

  it('presigns private file URLs on unique index, but omits URL on get-all and non-unique index', async () => {
    app = await createStorageApp('private', storage);

    // Unique index → presigned URL
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({
        rows: [{id: 1, title: 'Hi', authorId: 10, cover: 'f1'}],
      }) // SELECT
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const uniqueRes = await app.inject({method: 'GET', url: '/v1/posts/id/1'});
    expect(uniqueRes.statusCode).toBe(200);
    expect(uniqueRes.json().data.data.cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: 'https://signed/uploads/posts/cover/f1.png',
    });

    // Non-unique index → url: null
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: [{total: 1}]}) // COUNT
      .mockResolvedValueOnce({
        rows: [{id: 1, title: 'Hi', authorId: 10, cover: 'f1'}],
      }) // SELECT
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const listIndexRes = await app.inject({
      method: 'GET',
      url: '/v1/posts/authorId/10',
    });
    expect(listIndexRes.statusCode).toBe(200);
    expect(listIndexRes.json().data.data[0].cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: null,
    });

    // get-all → url: null
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: [{total: 1}]}) // COUNT
      .mockResolvedValueOnce({
        rows: [{id: 1, title: 'Hi', authorId: 10, cover: 'f1'}],
      }) // SELECT
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const getAllRes = await app.inject({method: 'GET', url: '/v1/posts/'});
    expect(getAllRes.statusCode).toBe(200);
    expect(getAllRes.json().data.data[0].cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: null,
    });
  });

  it('attaches file on POST and cleans up S3 object after commit on DELETE', async () => {
    app = await createStorageApp('private', storage);

    // POST
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'f1',
            key: 'uploads/posts/cover/f1.png',
            model: 'posts',
            field: 'cover',
            ownerId: null,
            contentType: 'image/png',
            size: 500,
            status: 'pending',
          },
        ],
      }) // SELECT storage_objects
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE attached
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // INSERT posts
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const postRes = await app.inject({
      method: 'POST',
      url: '/v1/posts/',
      payload: {title: 'Hello', authorId: 1, cover: 'f1'},
    });
    expect(postRes.statusCode).toBe(201);
    expect(postRes.json().data.cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: 'https://signed/uploads/posts/cover/f1.png',
    });

    // DELETE
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: [{cover: 'f1'}]}) // SELECT existing file ids
      .mockResolvedValueOnce({
        rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
      }) // SELECT keys
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE storage_objects deleted
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // DELETE posts
      .mockResolvedValueOnce({rows: []}); // COMMIT

    const delRes = await app.inject({
      method: 'DELETE',
      url: '/v1/posts/cover/f1',
    });
    expect(delRes.statusCode).toBe(204);
    expect(storage.deleteObjects).toHaveBeenCalledWith([
      'uploads/posts/cover/f1.png',
    ]);
  });

  it('replaces file on PATCH edit and deletes old S3 object after commit, and skips URL on search', async () => {
    app = await createStorageApp('private', storage);

    // Search → url: null
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: [{total: 1}]}) // COUNT
      .mockResolvedValueOnce({
        rows: [{id: 1, title: 'Hello', authorId: 1, cover: 'f1'}],
      }) // SELECT
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });

    const searchRes = await app.inject({
      method: 'GET',
      url: '/v1/posts/search/title?title_search=Hel',
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().data.data[0].cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: null,
    });

    // PATCH edit replacing f1 with f2
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: [{cover: 'f1'}]}) // SELECT existing
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'f2',
            key: 'uploads/posts/cover/f2.png',
            model: 'posts',
            field: 'cover',
            ownerId: null,
            contentType: 'image/png',
            size: 500,
            status: 'pending',
          },
        ],
      }) // SELECT f2
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE f2 attached
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE posts
      .mockResolvedValueOnce({
        rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
      }) // SELECT old keys
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE f1 deleted
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f2', key: 'uploads/posts/cover/f2.png'}],
    });

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/v1/posts/id/1',
      payload: {cover: 'f2'},
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.cover).toEqual({
      id: 'f2',
      key: 'uploads/posts/cover/f2.png',
      url: 'https://signed/uploads/posts/cover/f2.png',
    });
    expect(storage.deleteObjects).toHaveBeenCalledWith([
      'uploads/posts/cover/f1.png',
    ]);

    // PATCH with unchanged cover id skips deleting S3 object
    vi.mocked(storage.deleteObjects).mockClear();
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: [{cover: 'f2'}]}) // SELECT existing
      .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE posts
      .mockResolvedValueOnce({rows: []}); // COMMIT
    pgQueryMock.mockResolvedValueOnce({
      rows: [{id: 'f2', key: 'uploads/posts/cover/f2.png'}],
    });

    const sameRes = await app.inject({
      method: 'PATCH',
      url: '/v1/posts/id/1',
      payload: {cover: 'f2'},
    });
    expect(sameRes.statusCode).toBe(200);
    expect(storage.deleteObjects).not.toHaveBeenCalled();

    // PATCH 404 where rollback rejects hits catch branch cleanly
    pgClientQueryMock
      .mockResolvedValueOnce({rows: []}) // BEGIN
      .mockResolvedValueOnce({rows: []}) // SELECT existing (none)
      .mockResolvedValueOnce({rows: [], rowCount: 0}) // UPDATE (0 affected)
      .mockRejectedValueOnce(new Error('rollback failed')); // ROLLBACK

    const notFoundRes = await app.inject({
      method: 'PATCH',
      url: '/v1/posts/id/999',
      payload: {cover: null},
    });
    expect(notFoundRes.statusCode).toBe(404);
  });

  it('registers auth security schema when authentication enabled and returns 503 if storage missing', async () => {
    app = await createStorageApp('private', storage, true);

    const unauthUpload = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/upload-url',
      payload: {fileName: 'pic.png', contentType: 'image/png', size: 100},
    });
    expect(unauthUpload.statusCode).toBe(401);

    await app.close();
    app = await createStorageApp('private', storage, false);
    app.storage = null;

    const noStorageUpload = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/upload-url',
      payload: {fileName: 'pic.png', contentType: 'image/png', size: 100},
    });
    expect(noStorageUpload.statusCode).toBe(503);

    const noStorageDownload = await app.inject({
      method: 'POST',
      url: '/v1/posts/cover/download-url',
      payload: {ids: ['f1']},
    });
    expect(noStorageDownload.statusCode).toBe(503);
  });
});
