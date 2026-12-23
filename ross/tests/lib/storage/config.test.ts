import {describe, expect, it} from 'vitest';

import {resolveApiPolicy} from '@/lib/config/api';
import {redactConfig, REDACTED} from '@/lib/config/redact';
import {resolveConfig} from '@/lib/config/resolve';
import {getGeneratedApiIdentifiers} from '@/lib/config/route-registry';
import {deriveApiTags} from '@/lib/config/tags';
import {mapDataTypeToJsonSchema} from '@/lib/schema/types';
import {INTERNAL_STORAGE_MODEL} from '@/lib/storage/models';

import {validateConfig} from '@/validators/config';

const baseStorage = {
  engine: 's3' as const,
  access: 'private' as const,
  connection: {
    bucket: 'my-bucket',
    region: 'us-east-1',
    accessKeyId: 'AKIA123',
    secretAccessKey: 'SECRET123',
  },
};

describe('storage config resolution, validation, redaction, and policy', () => {
  it('omits infrastructure.storage when not configured and validates cleanly', () => {
    const resolved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        data: {
          models: {
            items: {fields: {id: {type: 'integer', primaryKey: true}}},
          },
        },
      },
      {mode: 'dev'},
    );

    expect('storage' in resolved.infrastructure).toBe(false);
    expect(INTERNAL_STORAGE_MODEL in resolved.data.models).toBe(false);
    expect(() => validateConfig(resolved)).not.toThrow();
  });

  it('resolves storage immutably, defaults presignedUrlExpiresIn, omits publicBaseUrl, and injects storage_objects', () => {
    const input = {
      application: {name: 'test', baseURL: 'http://localhost:3000'},
      infrastructure: {storage: baseStorage},
      data: {
        models: {
          posts: {
            fields: {
              id: {type: 'integer' as const, primaryKey: true},
              cover: {
                type: 'file' as const,
                file: {maxSize: 1024, mimeTypes: ['image/png']},
              },
            },
          },
        },
      },
    };

    const resolved = resolveConfig(input, {mode: 'dev'});
    expect(resolved.infrastructure.storage?.presignedUrlExpiresIn).toBe('15m');
    expect('publicBaseUrl' in resolved.infrastructure.storage!).toBe(false);
    expect(resolved.infrastructure.storage?.connection).not.toBe(
      input.infrastructure.storage.connection,
    );
    expect(INTERNAL_STORAGE_MODEL in resolved.data.models).toBe(true);
    expect(() => validateConfig(resolved)).not.toThrow();
  });

  it('rejects user-defined model named storage_objects when storage is configured', () => {
    expect(() =>
      resolveConfig(
        {
          application: {name: 'test', baseURL: 'http://localhost:3000'},
          infrastructure: {storage: baseStorage},
          data: {
            models: {
              [INTERNAL_STORAGE_MODEL]: {
                fields: {id: {type: 'string', primaryKey: true}},
              },
            },
          },
        },
        {mode: 'dev'},
      ),
    ).toThrow(/reserved/);
  });

  it('rejects file fields without infrastructure.storage', () => {
    const resolved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        data: {
          models: {
            posts: {
              fields: {
                id: {type: 'integer', primaryKey: true},
                cover: {type: 'file'},
              },
            },
          },
        },
      },
      {mode: 'dev'},
    );
    expect(() => validateConfig(resolved)).toThrow(
      'infrastructure.storage is required when models use file fields',
    );
  });

  it('rejects file fields on users model, file options on non-file fields, and >7d expiry', () => {
    const resolvedUsers = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {storage: baseStorage},
        data: {
          models: {
            users: {
              fields: {
                id: {type: 'integer', primaryKey: true},
                avatar: {type: 'file'},
              },
            },
          },
        },
      },
      {mode: 'dev'},
    );
    expect(() => validateConfig(resolvedUsers)).toThrow(
      /file fields on 'users' model are not supported/,
    );

    const resolvedWrongOpt = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {storage: baseStorage},
        data: {
          models: {
            posts: {
              fields: {
                id: {type: 'integer', primaryKey: true},
                title: {type: 'string', file: {maxSize: 100}},
              },
            },
          },
        },
      },
      {mode: 'dev'},
    );
    expect(() => validateConfig(resolvedWrongOpt)).toThrow(
      /"file" options are only allowed for type "file"/,
    );

    const resolvedBadExpiry = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {
          storage: {...baseStorage, presignedUrlExpiresIn: '8d'},
        },
        data: {models: {}},
      },
      {mode: 'dev'},
    );
    expect(() => validateConfig(resolvedBadExpiry)).toThrow(/cannot exceed 7d/);

    const resolvedPkAuto = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {storage: baseStorage},
        data: {
          models: {
            posts: {
              fields: {
                cover: {type: 'file', primaryKey: true, autoIncrement: true},
              },
            },
          },
        },
      },
      {mode: 'dev'},
    );
    expect(() => validateConfig(resolvedPkAuto)).toThrow(
      /file fields cannot be primaryKey/,
    );
    expect(() => validateConfig(resolvedPkAuto)).toThrow(
      /file fields cannot have autoIncrement/,
    );

    const directReserved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        data: {
          models: {
            [INTERNAL_STORAGE_MODEL]: {
              fields: {id: {type: 'string', primaryKey: true}},
            },
          },
        },
      },
      {mode: 'dev'},
    );
    expect(() => validateConfig(directReserved)).toThrow(
      /is reserved for internal storage tracking/,
    );
  });

  it('redacts storage secretAccessKey', () => {
    const resolved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {storage: baseStorage},
        data: {models: {}},
      },
      {mode: 'dev'},
    );
    const redacted = redactConfig(resolved);
    expect(redacted.infrastructure.storage?.connection.secretAccessKey).toBe(
      REDACTED,
    );
    expect(resolved.infrastructure.storage?.connection.secretAccessKey).toBe(
      'SECRET123',
    );
  });

  it('always hard-blocks storage_objects CRUD even when authentication is disabled', () => {
    const resolved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {storage: baseStorage},
        authentication: {enabled: false},
        apis: {
          'model.v1.storage_objects.unknown.insert': {enabled: true},
        },
        data: {models: {}},
      },
      {mode: 'dev'},
    );
    const policy = resolveApiPolicy(
      resolved,
      'model.v1.storage_objects.unknown.insert',
    );
    expect(policy.enabled).toBe(false);
  });

  it('registers storage upload/download identifiers and tags, and maps file JSON schema', () => {
    const resolved = resolveConfig(
      {
        application: {name: 'test', baseURL: 'http://localhost:3000'},
        infrastructure: {storage: baseStorage},
        data: {
          models: {
            posts: {
              fields: {
                id: {type: 'integer', primaryKey: true},
                cover: {type: 'file'},
              },
            },
          },
        },
      },
      {mode: 'dev'},
    );

    const ids = getGeneratedApiIdentifiers(resolved);
    expect(ids.has('storage.v1.posts.cover.uploadUrl')).toBe(true);
    expect(ids.has('storage.v1.posts.cover.downloadUrl')).toBe(true);
    expect(deriveApiTags('storage.v1.posts.cover.uploadUrl')).toEqual([
      'Posts',
      'Storage',
    ]);

    expect(mapDataTypeToJsonSchema('file', false)).toEqual({type: 'string'});
    expect(mapDataTypeToJsonSchema('file', true)).toEqual({
      type: 'object',
      nullable: true,
      properties: {
        id: {type: 'string'},
        key: {type: 'string'},
        url: {type: 'string', nullable: true},
      },
      required: ['id', 'key'],
    });
  });
});
