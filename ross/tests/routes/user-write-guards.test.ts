import {beforeEach, describe, expect, test, vi} from 'vitest';

import {
  ApisConfig,
  AuthenticationConfig,
  ModelConfig,
  RbacConfig,
} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';
import {pgClientQueryMock, pgQueryMock} from '@tests/helpers/db-mocks';
import {createTestApp, pgConfig} from '@tests/helpers/test-app';

describe('users CRUD write guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pgQueryMock.mockResolvedValue({rows: [], rowCount: 0});
    pgClientQueryMock.mockResolvedValue({rows: [], rowCount: 0});
  });

  const authConfig: AuthenticationConfig = {
    ...betterAuthConfig,
    mfa: {enabled: true},
  };

  const rbacConfig: RbacConfig = {
    enabled: true,
    roleField: 'role',
    defaultRole: 'viewer',
    roles: {
      admin: {includes: ['*']},
      viewer: {},
    },
  };

  const apisConfig: ApisConfig = {
    'model.v1.users.unknown.insert': {enabled: true, authorization: false},
    'model.v1.users.handle.edit': {enabled: true, authorization: false},
  };

  const autoSchemaUsersModel: Record<string, ModelConfig> = {
    users: {
      disableModelAPIs: false,
      fields: {
        handle: {type: 'string', unique: true, nullable: false, apis: ['edit']},
        bio: {type: 'string', nullable: true},
      },
    },
  };

  const customValidationUsersModel: Record<string, ModelConfig> = {
    users: {
      disableModelAPIs: false,
      validation: {
        type: 'object',
        properties: {
          id: {type: 'string'},
          name: {type: 'string'},
          email: {type: 'string'},
          handle: {type: 'string'},
          bio: {type: 'string'},
          emailVerified: {type: 'boolean'},
          twoFactorEnabled: {type: 'boolean'},
          role: {type: 'string'},
        },
        additionalProperties: false,
      },
      fields: {
        handle: {type: 'string', unique: true, nullable: false, apis: ['edit']},
        bio: {type: 'string', nullable: true},
      },
    },
  };

  test.each([
    ['auto schema', autoSchemaUsersModel],
    ['custom model.validation', customValidationUsersModel],
  ])(
    'POST /v1/users/ (%s) rejects emailVerified, twoFactorEnabled, and rbac.roleField',
    async (_label, models) => {
      const fastify = await createTestApp(
        pgConfig,
        models,
        apisConfig,
        undefined,
        authConfig,
        undefined,
        rbacConfig,
      );

      for (const forbidden of [
        {emailVerified: true},
        {twoFactorEnabled: true},
        {role: 'admin'},
      ]) {
        const res = await fastify.inject({
          method: 'POST',
          url: '/v1/users/',
          payload: {
            id: 'user-1',
            name: 'Alice',
            email: 'alice@example.com',
            handle: 'alice',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            ...forbidden,
          },
        });
        expect(res.statusCode).toBe(400);
      }

      const okRes = await fastify.inject({
        method: 'POST',
        url: '/v1/users/',
        payload: {
          id: 'user-1',
          name: 'Alice',
          email: 'alice@example.com',
          handle: 'alice',
          bio: 'hello',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      });
      expect(okRes.statusCode).toBe(201);

      const nonObjRes = await fastify.inject({
        method: 'POST',
        url: '/v1/users/',
        payload: ['not-an-object'],
      });
      expect(nonObjRes.statusCode).toBe(400);
      await fastify.close();
    },
  );

  test.each([
    ['auto schema', autoSchemaUsersModel],
    ['custom model.validation', customValidationUsersModel],
  ])(
    'PATCH & PUT /v1/users/handle/:handle (%s) reject emailVerified, twoFactorEnabled, and rbac.roleField',
    async (_label, models) => {
      const fastify = await createTestApp(
        pgConfig,
        models,
        apisConfig,
        undefined,
        authConfig,
        undefined,
        rbacConfig,
      );

      for (const method of ['PATCH', 'PUT'] as const) {
        for (const forbidden of [
          {emailVerified: true},
          {twoFactorEnabled: true},
          {role: 'admin'},
        ]) {
          const res = await fastify.inject({
            method,
            url: '/v1/users/handle/alice',
            payload: {
              name: 'Alice',
              email: 'alice@example.com',
              handle: 'alice',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
              ...forbidden,
            },
          });
          expect(res.statusCode).toBe(400);
        }
      }

      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [], rowCount: 1})
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const okPatch = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/handle/alice',
        payload: {bio: 'updated bio'},
      });
      expect(okPatch.statusCode).toBe(200);
      await fastify.close();
    },
  );
});
