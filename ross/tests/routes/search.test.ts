import {beforeEach, describe, expect, test} from 'vitest';

import {AuthenticationConfig, ModelConfig} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';
import {pgClientQueryMock, pgQueryMock} from '@tests/helpers/db-mocks';
import {
  createTestApp,
  mockAuthSession,
  pgConfig,
} from '@tests/helpers/test-app';

// Model with a single searchable field
const searchableModel: Record<string, ModelConfig> = {
  users: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        query: ['eq', 'lt', 'gt', 'lte', 'gte', 'in', 'ne', 'not_in'],
      },
      name: {
        type: 'string',
        apis: ['search'],
        query: ['sort', 'eq', 'ne'],
      },
      email: {type: 'string', query: ['eq', 'ne']},
    },
  },
};

// Model with multiple searchable fields
const multiSearchableModel: Record<string, ModelConfig> = {
  products: {
    fields: {
      id: {type: 'integer', primaryKey: true},
      title: {
        type: 'string',
        apis: ['search'],
        query: ['sort'],
      },
      description: {
        type: 'string',
        apis: ['search'],
      },
    },
  },
};

// Model with no searchable fields
const noSearchableModel: Record<string, ModelConfig> = {
  logs: {
    fields: {
      id: {type: 'integer', primaryKey: true},
      message: {type: 'string'},
    },
  },
};

const upAuthConfig: AuthenticationConfig = betterAuthConfig;

describe('test search api', () => {
  beforeEach(() => {
    pgClientQueryMock.mockClear();
    pgQueryMock.mockClear();
  });

  describe('happy path', () => {
    test('should return 200 with matching records', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [{total: 1}]}) // COUNT
        .mockResolvedValueOnce({
          rows: [{id: 1, name: 'Alice', email: 'alice@example.com'}],
          rowCount: 1,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=alice',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data.data).toEqual([
        {id: 1, name: 'Alice', email: 'alice@example.com'},
      ]);

      await fastify.close();
    });

    test('should build correct LIKE SQL query with lowercase pattern', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=Alice',
      });

      expect(pgClientQueryMock).toHaveBeenCalledTimes(4);
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'SELECT "id", "name", "email" FROM "users" WHERE LOWER("name") LIKE $1 LIMIT $2 OFFSET $3;',
        ['%alice%', 20, 0],
      );

      await fastify.close();
    });

    test('should return 200 with empty array when no records match', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=zzznomatch',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data.data).toEqual([]);

      await fastify.close();
    });

    test('should fallback to empty array when SELECT returns no rows property', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [{total: 0}]}) // COUNT
        .mockResolvedValueOnce({}) // no rows property
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data.data).toEqual([]);

      await fastify.close();
    });

    test('should include correct message in the response', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.json().message).toBe(
        'Successfully searched records from the users table',
      );

      await fastify.close();
    });

    test('should include default pagination in the response', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.json().data.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });

      await fastify.close();
    });
  });

  describe('pagination', () => {
    test('should use custom page and limit values', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&page=2&limit=15',
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'SELECT "id", "name", "email" FROM "users" WHERE LOWER("name") LIKE $1 LIMIT $2 OFFSET $3;',
        ['%al%', 15, 15],
      );

      await fastify.close();
    });

    test('should clamp page to 1 when page=0 is supplied', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&page=0&limit=10',
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'SELECT "id", "name", "email" FROM "users" WHERE LOWER("name") LIKE $1 LIMIT $2 OFFSET $3;',
        ['%al%', 10, 0],
      );

      await fastify.close();
    });

    test('should return correct pagination values in response body', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=bob&page=3&limit=10',
      });

      expect(response.json().data.pagination).toEqual({
        page: 3,
        limit: 10,
        total: 0,
        totalPages: 0,
      });

      await fastify.close();
    });
  });

  describe('filtering', () => {
    test('should combine LIKE with a _ne filter', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=ali&email_ne=bob@example.com',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"email" != $2');

      await fastify.close();
    });

    test('should combine LIKE with an _eq filter', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=ali&email_eq=alice@example.com',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('LOWER("name") LIKE $1');
      expect(callArgs[0]).toContain('"email" = $2');
      expect(callArgs[0]).toContain('AND');
      expect(callArgs[1]).toContain('%ali%');
      expect(callArgs[1]).toContain('alice@example.com');

      await fastify.close();
    });

    test('should apply _lt filter alongside LIKE', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&id_lt=100',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"id" < $2');
      expect(callArgs[1][1]).toBe(100);

      await fastify.close();
    });

    test('should apply _gt filter alongside LIKE', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&id_gt=0',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"id" > $2');
      expect(callArgs[1][1]).toBe(0);

      await fastify.close();
    });

    test('should apply _gte filter alongside LIKE', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&id_gte=1',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"id" >= $2');
      expect(callArgs[1][1]).toBe(1);

      await fastify.close();
    });

    test('should apply _lte filter alongside LIKE', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&id_lte=50',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"id" <= $2');
      expect(callArgs[1][1]).toBe(50);

      await fastify.close();
    });

    test('should apply _in filter alongside LIKE', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&id_in=1,2,3',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"id" IN ($2, $3, $4)');
      expect(callArgs[1][1]).toBe(1);
      expect(callArgs[1][2]).toBe(2);
      expect(callArgs[1][3]).toBe(3);

      await fastify.close();
    });

    test('should apply _not_in filter alongside LIKE', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&id_not_in=10,20,30',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"id" NOT IN ($2, $3, $4)');
      expect(callArgs[1][1]).toBe(10);
      expect(callArgs[1][2]).toBe(20);
      expect(callArgs[1][3]).toBe(30);

      await fastify.close();
    });
  });

  describe('sorting', () => {
    test('should apply ORDER BY ASC when orderBy is set', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&orderBy=name',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('ORDER BY "name" ASC');

      await fastify.close();
    });

    test('should apply ORDER BY DESC when orderDir=desc', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al&orderBy=name&orderDir=desc',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('ORDER BY "name" DESC');

      await fastify.close();
    });

    test('should not add ORDER BY when orderBy is absent', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=al',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).not.toContain('ORDER BY');

      await fastify.close();
    });
  });

  describe('multiple searchable fields', () => {
    test('should register separate search routes for each searchable field', async () => {
      const fastify = await createTestApp(pgConfig, multiSearchableModel);

      // Search by title
      const byTitle = await fastify.inject({
        method: 'GET',
        url: '/v1/products/search/title?title_search=rocket',
      });
      expect(byTitle.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "title", "description" FROM "products" WHERE LOWER("title") LIKE $1 LIMIT $2 OFFSET $3;',
        ['%rocket%', 20, 0],
      );

      pgClientQueryMock.mockClear();
      pgQueryMock.mockClear();

      // Search by description
      const byDescription = await fastify.inject({
        method: 'GET',
        url: '/v1/products/search/description?description_search=rocket&title_search=ignored',
      });
      expect(byDescription.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "title", "description" FROM "products" WHERE LOWER("description") LIKE $1 LIMIT $2 OFFSET $3;',
        ['%rocket%', 20, 0],
      );

      await fastify.close();
    });
  });

  describe('error handling', () => {
    test('should return 404 when the search API is disabled via config', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel, {
        'model.v1.users.name.search': {enabled: false},
      });

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();
      await fastify.close();
    });

    test('should return 500 when database query throws before BEGIN', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);
      pgClientQueryMock.mockRejectedValueOnce(new Error('DB connection lost'));

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should return 500 when count query fails after BEGIN', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN succeeds
        .mockRejectedValueOnce(new Error('Count failed')) // COUNT fails
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // ROLLBACK

      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should handle rollback failure gracefully after count query error', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN succeeds
        .mockRejectedValueOnce(new Error('Count failed')) // COUNT fails
        .mockRejectedValueOnce(new Error('Rollback failed')); // ROLLBACK fails

      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });
  });

  describe('limit edge cases', () => {
    test('should reject limit=0 with 400 due to minimum constraint', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=test&limit=0',
      });

      expect(response.statusCode).toBe(400);

      await fastify.close();
    });
  });

  describe('edge cases', () => {
    test('should return 404 when model has no searchable fields', async () => {
      const fastify = await createTestApp(pgConfig, noSearchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/logs/search/message?message_search=error',
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });

    test('should return 404 for an unknown model', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/nonexistent/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });

    test('should treat empty search term as a wildcard that matches everything', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      // empty search term becomes %%
      expect(callArgs[1][0]).toBe('%%');

      await fastify.close();
    });

    test('should ignore unrecognized filter operator patterns', async () => {
      const fastify = await createTestApp(pgConfig, searchableModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/users/search/name?name_search=alice&name_contains=foo',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      // Only the LIKE clause should appear, not any clause for `name_contains`
      expect(callArgs[0]).toBe(
        'SELECT "id", "name", "email" FROM "users" WHERE LOWER("name") LIKE $1 LIMIT $2 OFFSET $3;',
      );

      await fastify.close();
    });
  });

  describe('authentication', () => {
    const authSearchModel: Record<string, ModelConfig> = {
      members: {
        fields: {
          id: {type: 'integer', primaryKey: true},
          name: {type: 'string', apis: ['search']},
          email: {type: 'string'},
        },
      },
    };
    const apisConfig = {
      'model.v1.members.name.search': {
        enabled: true,
        authorization: true,
      },
    };

    test('should return 401 when auth is enabled and no token is provided', async () => {
      const fastify = await createTestApp(
        pgConfig,
        authSearchModel,
        apisConfig,
        undefined,
        upAuthConfig,
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/members/search/name?name_search=test',
      });

      expect(response.statusCode).toBe(401);
      await fastify.close();
    });

    test('should return 200 when auth is enabled and valid token is provided', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [{total: 1}]}) // COUNT
        .mockResolvedValueOnce({
          rows: [{id: 1, name: 'Alice', email: 'alice@example.com'}],
          rowCount: 1,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(
        pgConfig,
        authSearchModel,
        apisConfig,
        undefined,
        upAuthConfig,
      );

      const token = mockAuthSession(fastify, {
        id: 1,
        email: 'test@example.com',
      });

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/members/search/name?name_search=alice',
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toHaveLength(1);
      await fastify.close();
    });
  });

  describe('API variants', () => {
    test('should register additional variant endpoint when apiVariants is configured', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [{total: 1}]}) // COUNT
        .mockResolvedValueOnce({
          rows: [{id: 1, name: 'Alice', email: 'alice@example.com'}],
          rowCount: 1,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(
        pgConfig,
        searchableModel,
        undefined,
        undefined,
        undefined,
        {
          'model.v1.users.name.search': {
            variants: ['admin'],
          },
        },
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/admin/users/search/name?name_search=alice',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data.data).toEqual([
        {id: 1, name: 'Alice', email: 'alice@example.com'},
      ]);

      await fastify.close();
    });

    test('should not register variant endpoint when disabled in apis config', async () => {
      const fastify = await createTestApp(
        pgConfig,
        searchableModel,
        {
          'model.admin.users.name.search': {
            enabled: false,
          },
        },
        undefined,
        undefined,
        {
          'model.v1.users.name.search': {
            variants: ['admin'],
          },
        },
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/admin/users/search/name?name_search=alice',
      });

      expect(response.statusCode).toBe(404);

      await fastify.close();
    });
  });
});
