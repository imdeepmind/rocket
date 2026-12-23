import Fastify, {FastifyInstance} from 'fastify';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import storagePlugin from '@/plugin/storage';

import {resolveConfig} from '@/lib/config/resolve';
import {createS3Storage} from '@/lib/storage/s3';

import {IStorage} from '@/interfaces/storage';

vi.mock('@/lib/storage/s3', () => ({
  createS3Storage: vi.fn(),
}));

function createStorageMock(): IStorage {
  return {
    createPresignedPost: vi.fn(),
    createPresignedGetUrl: vi.fn(),
    headObject: vi.fn(),
    deleteObjects: vi.fn(),
    buildPublicUrl: vi.fn(),
    destroy: vi.fn().mockResolvedValue(undefined),
  };
}

describe('storage plugin', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('decorates storage as null when infrastructure.storage is not configured', async () => {
    app = Fastify();
    app.appConfig = resolveConfig(
      {application: {name: 'test'}, data: {models: {}}},
      {mode: 'dev'},
    );

    await app.register(storagePlugin);
    await app.ready();

    expect(createS3Storage).not.toHaveBeenCalled();
    expect(app.storage).toBeNull();
  });

  it('creates S3 storage from appConfig.infrastructure.storage and destroys on close', async () => {
    const storage = createStorageMock();
    vi.mocked(createS3Storage).mockReturnValue(storage);

    app = Fastify();
    app.appConfig = resolveConfig(
      {
        application: {name: 'test'},
        infrastructure: {
          storage: {
            engine: 's3',
            access: 'private',
            connection: {bucket: 'my-bucket', region: 'us-east-1'},
          },
        },
        data: {models: {}},
      },
      {mode: 'dev'},
    );

    await app.register(storagePlugin);
    await app.ready();

    expect(createS3Storage).toHaveBeenCalledWith(
      app.appConfig.infrastructure.storage,
    );
    expect(app.storage).toBe(storage);

    await app.close();
    expect(storage.destroy).toHaveBeenCalledTimes(1);
  });
});
