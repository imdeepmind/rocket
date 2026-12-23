import {beforeEach, describe, expect, it, vi} from 'vitest';

import {createS3Storage} from '@/lib/storage/s3';

import {ResolvedStorageConfig} from '@/interfaces/config';

const sendMock = vi.fn();
const destroyMock = vi.fn();
const s3ClientCtorMock = vi.fn();
const createPresignedPostMock = vi.fn();
const getSignedUrlMock = vi.fn();

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class MockS3Client {
    constructor(cfg: unknown) {
      s3ClientCtorMock(cfg);
    }
    send = sendMock;
    destroy = destroyMock;
  },
  DeleteObjectsCommand: class MockDeleteObjectsCommand {
    constructor(public input: unknown) {}
  },
  GetObjectCommand: class MockGetObjectCommand {
    constructor(public input: unknown) {}
  },
  HeadObjectCommand: class MockHeadObjectCommand {
    constructor(public input: unknown) {}
  },
}));

vi.mock('@aws-sdk/s3-presigned-post', () => ({
  createPresignedPost: (...args: unknown[]) => createPresignedPostMock(...args),
}));

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: unknown[]) => getSignedUrlMock(...args),
}));

const baseConfig: ResolvedStorageConfig = {
  engine: 's3',
  access: 'private',
  connection: {
    bucket: 'my-bucket',
    region: 'us-east-1',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRETEXAMPLE',
  },
  presignedUrlExpiresIn: '15m',
};

describe('createS3Storage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('constructs S3Client with explicit credentials when provided', () => {
    createS3Storage(baseConfig);
    expect(s3ClientCtorMock).toHaveBeenCalledWith({
      region: 'us-east-1',
      credentials: {
        accessKeyId: 'AKIAEXAMPLE',
        secretAccessKey: 'SECRETEXAMPLE',
      },
    });
  });

  it('omits credentials when accessKeyId/secretAccessKey are absent', () => {
    createS3Storage({
      ...baseConfig,
      connection: {bucket: 'my-bucket', region: 'eu-west-1'},
    });
    expect(s3ClientCtorMock).toHaveBeenCalledWith({region: 'eu-west-1'});
  });

  it('passes endpoint and forcePathStyle when configured', () => {
    createS3Storage({
      ...baseConfig,
      connection: {
        bucket: 'my-bucket',
        region: 'us-east-1',
        endpoint: 'http://localhost:9000',
        forcePathStyle: true,
      },
    });
    expect(s3ClientCtorMock).toHaveBeenCalledWith({
      region: 'us-east-1',
      endpoint: 'http://localhost:9000',
      forcePathStyle: true,
    });
  });

  it('creates a presigned POST enforcing min size 1, maxSize, and content type', async () => {
    createPresignedPostMock.mockResolvedValueOnce({
      url: 'https://my-bucket.s3.amazonaws.com',
      fields: {key: 'uploads/a.png'},
    });

    const storage = createS3Storage(baseConfig);
    const result = await storage.createPresignedPost({
      key: 'uploads/a.png',
      contentType: 'image/png',
      maxSize: 1024,
      expiresIn: '5m',
    });

    expect(result).toEqual({
      url: 'https://my-bucket.s3.amazonaws.com',
      fields: {key: 'uploads/a.png'},
    });
    expect(createPresignedPostMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        Bucket: 'my-bucket',
        Key: 'uploads/a.png',
        Conditions: [
          ['content-length-range', 1, 1024],
          ['eq', '$Content-Type', 'image/png'],
        ],
        Fields: {'Content-Type': 'image/png'},
        Expires: 300,
      }),
    );
  });

  it('creates a presigned GET URL with converted expiry seconds', async () => {
    getSignedUrlMock.mockResolvedValueOnce('https://signed.example.com/file');
    const storage = createS3Storage(baseConfig);

    const url = await storage.createPresignedGetUrl('uploads/a.png', '10m');

    expect(url).toBe('https://signed.example.com/file');
    expect(getSignedUrlMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        input: {Bucket: 'my-bucket', Key: 'uploads/a.png'},
      }),
      {expiresIn: 600},
    );
  });

  it('returns metadata on headObject and null on 404/NotFound', async () => {
    sendMock.mockResolvedValueOnce({
      ContentLength: 2048,
      ContentType: 'image/png',
    });
    const storage = createS3Storage(baseConfig);
    await expect(storage.headObject('uploads/a.png')).resolves.toEqual({
      contentLength: 2048,
      contentType: 'image/png',
    });

    sendMock.mockRejectedValueOnce({name: 'NotFound'});
    await expect(storage.headObject('uploads/missing.png')).resolves.toBeNull();

    sendMock.mockRejectedValueOnce({$metadata: {httpStatusCode: 404}});
    await expect(
      storage.headObject('uploads/missing2.png'),
    ).resolves.toBeNull();

    const unexpected = new Error('AccessDenied');
    sendMock.mockRejectedValueOnce(unexpected);
    await expect(storage.headObject('uploads/forbidden.png')).rejects.toThrow(
      'AccessDenied',
    );

    sendMock.mockRejectedValueOnce(null);
    await expect(storage.headObject('uploads/nullerr.png')).rejects.toBeNull();
  });

  it('batches deleteObjects up to 1000 keys and surfaces Errors', async () => {
    const storage = createS3Storage(baseConfig);
    await storage.deleteObjects([]);
    expect(sendMock).not.toHaveBeenCalled();

    sendMock.mockResolvedValue({});
    const keys = Array.from({length: 1200}, (_, i) => `k/${i}`);
    await storage.deleteObjects(keys);
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(sendMock.mock.calls[0][0].input.Delete.Objects).toHaveLength(1000);
    expect(sendMock.mock.calls[1][0].input.Delete.Objects).toHaveLength(200);

    sendMock.mockResolvedValueOnce({
      Errors: [{Key: 'k/bad', Code: 'AccessDenied'}, {}],
    });
    await expect(storage.deleteObjects(['k/bad'])).rejects.toThrow(
      'Failed to delete S3 object(s): k/bad (AccessDenied), unknown (Error)',
    );
  });

  it('builds public URLs for publicBaseUrl, endpoint, and AWS S3', () => {
    const withCdn = createS3Storage({
      ...baseConfig,
      access: 'public',
      publicBaseUrl: 'https://cdn.example.com/',
    });
    expect(withCdn.buildPublicUrl('uploads/my file.png')).toBe(
      'https://cdn.example.com/uploads/my%20file.png',
    );

    const withPathStyle = createS3Storage({
      ...baseConfig,
      access: 'public',
      connection: {
        bucket: 'my-bucket',
        region: 'us-east-1',
        endpoint: 'http://localhost:9000/',
        forcePathStyle: true,
      },
    });
    expect(withPathStyle.buildPublicUrl('uploads/a.png')).toBe(
      'http://localhost:9000/my-bucket/uploads/a.png',
    );

    const withVirtualEndpoint = createS3Storage({
      ...baseConfig,
      access: 'public',
      connection: {
        bucket: 'my-bucket',
        region: 'us-east-1',
        endpoint: 'https://nyc3.digitaloceanspaces.com',
      },
    });
    expect(withVirtualEndpoint.buildPublicUrl('uploads/a.png')).toBe(
      'https://my-bucket.nyc3.digitaloceanspaces.com/uploads/a.png',
    );

    const awsDefault = createS3Storage({
      ...baseConfig,
      access: 'public',
    });
    expect(awsDefault.buildPublicUrl('uploads/a.png')).toBe(
      'https://my-bucket.s3.us-east-1.amazonaws.com/uploads/a.png',
    );
  });

  it('destroys underlying S3Client on destroy()', async () => {
    const storage = createS3Storage(baseConfig);
    await storage.destroy();
    expect(destroyMock).toHaveBeenCalledTimes(1);
  });
});
