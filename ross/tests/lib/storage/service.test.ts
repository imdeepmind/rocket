import {FastifyInstance} from 'fastify';
import {describe, expect, it, vi} from 'vitest';

import {resolveConfig} from '@/lib/config/resolve';
import {
  buildObjectKey,
  deleteStorageKeysBestEffort,
  isMimeTypeAllowed,
  markFilesDeletedAndGetKeys,
  resolveFileObjectsForRows,
  resolveFileUrl,
  sanitizeExtension,
  selectFileValuesForWhere,
  validateAndAttachFileFields,
} from '@/lib/storage/service';

import {TransactionClient} from '@/interfaces/database';
import {IStorage} from '@/interfaces/storage';

function makeApp(access: 'public' | 'private', authEnabled = false) {
  const storage: IStorage = {
    createPresignedPost: vi.fn(),
    createPresignedGetUrl: vi
      .fn()
      .mockImplementation(async (key: string) => `https://signed/${key}`),
    headObject: vi
      .fn()
      .mockResolvedValue({contentLength: 500, contentType: 'image/png'}),
    deleteObjects: vi.fn().mockResolvedValue(undefined),
    buildPublicUrl: vi
      .fn()
      .mockImplementation((key: string) => `https://cdn/${key}`),
    destroy: vi.fn().mockResolvedValue(undefined),
  };

  const config = resolveConfig(
    {
      application: {name: 'test', baseURL: 'http://localhost:3000'},
      infrastructure: {
        storage: {
          engine: 's3',
          access,
          connection: {bucket: 'my-bucket', region: 'us-east-1'},
          ...(access === 'public' ? {publicBaseUrl: 'https://cdn'} : {}),
        },
      },
      authentication: authEnabled
        ? {enabled: true, secret: 'a'.repeat(32)}
        : {enabled: false},
      data: {models: {}},
    },
    {mode: 'dev'},
  );

  const db = {
    query: vi.fn(),
  };
  const log = {
    error: vi.fn(),
  };

  const app = {
    storage,
    db,
    log,
    appConfig: config,
  } as unknown as FastifyInstance;

  return {app, config, storage, db, log};
}

function makeTx(queryImpl = vi.fn()): TransactionClient {
  return {
    query: queryImpl,
    commit: vi.fn().mockResolvedValue(undefined),
    rollback: vi.fn().mockResolvedValue(undefined),
    release: vi.fn(),
  };
}

describe('storage service helpers', () => {
  it('sanitizes extensions and builds safe object keys', () => {
    expect(sanitizeExtension('../../evil/photo.PNG')).toBe('.png');
    expect(sanitizeExtension('noext')).toBe('');
    expect(sanitizeExtension('bad.exe!@#')).toBe('');

    expect(
      buildObjectKey(
        'posts',
        'cover',
        '01JABC',
        '../my photo.JPG',
        'custom/dir',
      ),
    ).toBe('custom/dir/posts/cover/01JABC.jpg');
    expect(buildObjectKey('posts', 'cover', '01JABC', 'file.png')).toBe(
      'uploads/posts/cover/01JABC.png',
    );
  });

  it('matches exact and wildcard MIME types', () => {
    expect(isMimeTypeAllowed('image/png', undefined)).toBe(true);
    expect(isMimeTypeAllowed('image/png; charset=utf-8', ['image/png'])).toBe(
      true,
    );
    expect(isMimeTypeAllowed('image/webp', ['image/*'])).toBe(true);
    expect(isMimeTypeAllowed('application/pdf', ['image/*'])).toBe(false);
  });

  it('resolves file objects in one batch query for public and private buckets', async () => {
    const {app, config, db} = makeApp('private');
    db.query.mockResolvedValueOnce({
      rows: [
        {id: 'f1', key: 'uploads/posts/cover/f1.png'},
        {id: 'f2', key: 'uploads/posts/cover/f2.png'},
      ],
    });

    const rows = [
      {id: 1, cover: 'f1'},
      {id: 2, cover: 'f2'},
      {id: 3, cover: null},
      {id: 4, cover: 'missing'},
    ];

    const listResult = await resolveFileObjectsForRows(
      app,
      config,
      ['cover'],
      rows,
      {presign: false},
    );
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(listResult[0].cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: null,
    });
    expect(listResult[2].cover).toBeNull();
    expect(listResult[3].cover).toBeNull();

    // Multiple file fields on the same row
    db.query.mockResolvedValueOnce({
      rows: [
        {id: 'f1', key: 'uploads/posts/cover/f1.png'},
        {id: 'f2', key: 'uploads/posts/thumb/f2.png'},
      ],
    });
    const multiFieldResult = await resolveFileObjectsForRows(
      app,
      config,
      ['cover', 'thumb'],
      [
        {id: 1, cover: 'f1', thumb: 'f2'},
        {id: 2, cover: 'f1'},
      ],
      {presign: false},
    );
    expect(multiFieldResult[0]).toEqual({
      id: 1,
      cover: {id: 'f1', key: 'uploads/posts/cover/f1.png', url: null},
      thumb: {id: 'f2', key: 'uploads/posts/thumb/f2.png', url: null},
    });
    expect(multiFieldResult[1]).toEqual({
      id: 2,
      cover: {id: 'f1', key: 'uploads/posts/cover/f1.png', url: null},
    });

    db.query.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });
    const singleResult = await resolveFileObjectsForRows(
      app,
      config,
      ['cover'],
      [{id: 1, cover: 'f1'}],
      {presign: true},
    );
    expect(singleResult[0].cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: 'https://signed/uploads/posts/cover/f1.png',
    });

    const pub = makeApp('public');
    pub.db.query.mockResolvedValueOnce({
      rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
    });
    const pubListResult = await resolveFileObjectsForRows(
      pub.app,
      pub.config,
      ['cover'],
      [{id: 1, cover: 'f1'}],
      {presign: false},
    );
    expect(pubListResult[0].cover).toEqual({
      id: 'f1',
      key: 'uploads/posts/cover/f1.png',
      url: 'https://cdn/uploads/posts/cover/f1.png',
    });
  });

  it('validates and attaches pending uploaded files and rejects invalid cases', async () => {
    const {app, config, storage} = makeApp('private', true);
    const fileFields = [
      [
        'cover',
        {
          type: 'file' as const,
          file: {maxSize: 1024, mimeTypes: ['image/*']},
        },
      ] as [
        string,
        {type: 'file'; file: {maxSize: number; mimeTypes: string[]}},
      ],
    ];

    // Happy path
    const txOk = makeTx(
      vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'f1',
              key: 'uploads/posts/cover/f1.png',
              model: 'posts',
              field: 'cover',
              ownerId: 'u1',
              contentType: 'image/png',
              size: 500,
              status: 'pending',
            },
          ],
        })
        .mockResolvedValueOnce({rows: [], changes: 1}),
    );
    await expect(
      validateAndAttachFileFields(
        txOk,
        app,
        config,
        'posts',
        fileFields,
        {cover: 'f1'},
        {userId: 'u1'},
      ),
    ).resolves.toBeUndefined();

    // Skips already-attached existing IDs
    const txSkip = makeTx();
    await validateAndAttachFileFields(
      txSkip,
      app,
      config,
      'posts',
      fileFields,
      {cover: 'f1'},
      {userId: 'u1', existingFileIds: new Set(['f1'])},
    );
    expect(txSkip.query).not.toHaveBeenCalled();

    // Wrong owner (with undefined userId)
    const txOwner = makeTx(
      vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'f2',
            key: 'uploads/posts/cover/f2.png',
            model: 'posts',
            field: 'cover',
            ownerId: 'u2',
            contentType: 'image/png',
            size: 500,
            status: 'pending',
          },
        ],
      }),
    );
    await expect(
      validateAndAttachFileFields(
        txOwner,
        app,
        config,
        'posts',
        fileFields,
        {cover: 'f2'},
        {},
      ),
    ).rejects.toMatchObject({statusCode: 403});

    // headObject without contentLength/contentType still attaches
    vi.mocked(storage.headObject).mockResolvedValueOnce({});
    const txNoMeta = makeTx(
      vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'f2b',
              key: 'uploads/posts/cover/f2b.png',
              model: 'posts',
              field: 'cover',
              ownerId: 'u1',
              contentType: 'image/png',
              size: 500,
              status: 'pending',
            },
          ],
        })
        .mockResolvedValueOnce({rows: [], changes: 1}),
    );
    await expect(
      validateAndAttachFileFields(
        txNoMeta,
        app,
        config,
        'posts',
        fileFields,
        {cover: 'f2b'},
        {userId: 'u1'},
      ),
    ).resolves.toBeUndefined();

    // Missing in S3
    vi.mocked(storage.headObject).mockResolvedValueOnce(null);
    const txMissing = makeTx(
      vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'f3',
            key: 'uploads/posts/cover/f3.png',
            model: 'posts',
            field: 'cover',
            ownerId: 'u1',
            contentType: 'image/png',
            size: 500,
            status: 'pending',
          },
        ],
      }),
    );
    await expect(
      validateAndAttachFileFields(
        txMissing,
        app,
        config,
        'posts',
        fileFields,
        {cover: 'f3'},
        {userId: 'u1'},
      ),
    ).rejects.toMatchObject({statusCode: 400});

    // Exceeds maxSize
    vi.mocked(storage.headObject).mockResolvedValueOnce({
      contentLength: 99999,
      contentType: 'image/png',
    });
    const txTooBig = makeTx(
      vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'f4',
            key: 'uploads/posts/cover/f4.png',
            model: 'posts',
            field: 'cover',
            ownerId: 'u1',
            contentType: 'image/png',
            size: 500,
            status: 'pending',
          },
        ],
      }),
    );
    await expect(
      validateAndAttachFileFields(
        txTooBig,
        app,
        config,
        'posts',
        fileFields,
        {cover: 'f4'},
        {userId: 'u1'},
      ),
    ).rejects.toMatchObject({statusCode: 400});
  });

  it('marks files deleted and swallows best-effort S3 delete errors', async () => {
    const {app, storage, log} = makeApp('private');
    const tx = makeTx(
      vi
        .fn()
        .mockResolvedValueOnce({
          rows: [{id: 'f1', key: 'uploads/posts/cover/f1.png'}],
        })
        .mockResolvedValueOnce({rows: [], changes: 1}),
    );

    const keys = await markFilesDeletedAndGetKeys(tx, ['f1', 'f1']);
    expect(keys).toEqual(['uploads/posts/cover/f1.png']);
    expect(tx.query).toHaveBeenCalledTimes(2);

    vi.mocked(storage.deleteObjects).mockRejectedValueOnce(
      new Error('S3 down'),
    );
    await expect(
      deleteStorageKeysBestEffort(app, keys),
    ).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();

    // Early-return branches
    await expect(deleteStorageKeysBestEffort(app, [])).resolves.toBeUndefined();
    await expect(markFilesDeletedAndGetKeys(tx, [])).resolves.toEqual([]);
    const txNoKeys = makeTx(vi.fn().mockResolvedValueOnce({rows: []}));
    await expect(
      markFilesDeletedAndGetKeys(txNoKeys, ['missing']),
    ).resolves.toEqual([]);
    await expect(
      selectFileValuesForWhere(tx, 'posts', [], '"id" = $1', [1]),
    ).resolves.toEqual([]);
    const noStorageApp = {
      ...app,
      storage: null,
    } as unknown as FastifyInstance;
    await expect(
      resolveFileUrl(noStorageApp, app.appConfig, 'k', true),
    ).resolves.toBeNull();
    const emptyRows = [{id: 1}];
    await expect(
      resolveFileObjectsForRows(app, app.appConfig, ['cover'], emptyRows, {
        presign: false,
      }),
    ).resolves.toBe(emptyRows);
    await expect(
      resolveFileObjectsForRows(app, app.appConfig, [], emptyRows, {
        presign: false,
      }),
    ).resolves.toBe(emptyRows);
    await expect(
      resolveFileObjectsForRows(
        app,
        app.appConfig,
        ['cover'],
        [{id: 1, cover: null}],
        {
          presign: false,
        },
      ),
    ).resolves.toEqual([{id: 1, cover: null}]);
  });

  it('covers remaining validateAndAttachFileFields rejection branches', async () => {
    const {app, config, storage} = makeApp('private', false);
    const fileFields = [
      [
        'cover',
        {
          type: 'file' as const,
          file: {maxSize: 1024, mimeTypes: ['image/png']},
        },
      ] as [
        string,
        {type: 'file'; file: {maxSize: number; mimeTypes: string[]}},
      ],
    ];

    // No-op branches
    const noopTx = makeTx();
    await validateAndAttachFileFields(noopTx, app, config, 'posts', [], {
      cover: 'f1',
    });
    await validateAndAttachFileFields(
      noopTx,
      app,
      config,
      'posts',
      fileFields,
      {title: 'hi'},
    );
    await validateAndAttachFileFields(
      noopTx,
      app,
      config,
      'posts',
      fileFields,
      {cover: null},
    );
    expect(noopTx.query).not.toHaveBeenCalled();

    // Invalid value type
    await expect(
      validateAndAttachFileFields(noopTx, app, config, 'posts', fileFields, {
        cover: '',
      }),
    ).rejects.toMatchObject({statusCode: 400});

    // Not found
    const txNotFound = makeTx(vi.fn().mockResolvedValueOnce({rows: []}));
    await expect(
      validateAndAttachFileFields(
        txNotFound,
        app,
        config,
        'posts',
        fileFields,
        {cover: 'missing'},
      ),
    ).rejects.toMatchObject({statusCode: 400});

    // Wrong model/field
    const txWrong = makeTx(
      vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'f1',
            key: 'k',
            model: 'other',
            field: 'cover',
            ownerId: null,
            contentType: 'image/png',
            size: 100,
            status: 'pending',
          },
        ],
      }),
    );
    await expect(
      validateAndAttachFileFields(txWrong, app, config, 'posts', fileFields, {
        cover: 'f1',
      }),
    ).rejects.toMatchObject({statusCode: 400});

    // Wrong status
    const txStatus = makeTx(
      vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'f1',
            key: 'k',
            model: 'posts',
            field: 'cover',
            ownerId: null,
            contentType: 'image/png',
            size: 100,
            status: 'attached',
          },
        ],
      }),
    );
    await expect(
      validateAndAttachFileFields(txStatus, app, config, 'posts', fileFields, {
        cover: 'f1',
      }),
    ).rejects.toMatchObject({statusCode: 400});

    // Disallowed mime type on headObject
    vi.mocked(storage.headObject).mockResolvedValueOnce({
      contentLength: 100,
      contentType: 'application/pdf',
    });
    const txMime = makeTx(
      vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'f1',
            key: 'k',
            model: 'posts',
            field: 'cover',
            ownerId: null,
            contentType: 'application/pdf',
            size: 100,
            status: 'pending',
          },
        ],
      }),
    );
    await expect(
      validateAndAttachFileFields(txMime, app, config, 'posts', fileFields, {
        cover: 'f1',
      }),
    ).rejects.toMatchObject({statusCode: 400});

    // Optimistic race (changes === 0)
    vi.mocked(storage.headObject).mockResolvedValueOnce({
      contentLength: 100,
      contentType: 'image/png',
    });
    const txRace = makeTx(
      vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'f1',
              key: 'k',
              model: 'posts',
              field: 'cover',
              ownerId: null,
              contentType: 'image/png',
              size: 100,
              status: 'pending',
            },
          ],
        })
        .mockResolvedValueOnce({rows: [], changes: 0}),
    );
    await expect(
      validateAndAttachFileFields(txRace, app, config, 'posts', fileFields, {
        cover: 'f1',
      }),
    ).rejects.toMatchObject({statusCode: 400});
  });
});
