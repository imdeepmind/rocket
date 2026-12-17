import {beforeEach, describe, expect, test} from 'vitest';

import {
  ApisConfig,
  AuthenticationConfig,
  ModelConfig,
} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';
import {pgClientQueryMock, pgQueryMock} from '@tests/helpers/db-mocks';
import {
  createTestApp,
  mockAuthSession,
  pgConfig,
} from '@tests/helpers/test-app';

// Model with a unique (primaryKey) field — returns single record
const uniqueFieldModel: Record<string, ModelConfig> = {
  users: {
    fields: {
      id: {type: 'integer', primaryKey: true},
      name: {type: 'string'},
      email: {type: 'string'},
    },
  },
};

// Model with a unique but non-PK field
const uniqueNonPkModel: Record<string, ModelConfig> = {
  users: {
    fields: {
      id: {type: 'integer', primaryKey: true},
      email: {type: 'string', unique: true},
    },
  },
};

// Model with an indexable (non-unique) field — returns array
const indexableFieldModel: Record<string, ModelConfig> = {
  posts: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        query: ['sort', 'eq', 'lt', 'gt', 'lte', 'gte', 'in', 'ne'],
      },
      category: {
        type: 'string',
        apis: ['index'],
        query: ['sort', 'eq'],
      },
      title: {
        type: 'string',
        query: ['sort', 'eq'],
      },
    },
  },
};

// Model with both unique and indexable fields
const mixedFieldModel: Record<string, ModelConfig> = {
  articles: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        query: ['sort', 'eq', 'lt', 'gt', 'lte', 'gte', 'in'],
      },
      slug: {type: 'string', unique: true},
      tag: {
        type: 'string',
        apis: ['index'],
        query: ['sort', 'eq'],
      },
    },
  },
};

// Model with no index-eligible fields
const noIndexFieldModel: Record<string, ModelConfig> = {
  logs: {
    fields: {
      message: {type: 'string'},
      level: {type: 'string'},
    },
  },
};

const upAuthConfig: AuthenticationConfig = betterAuthConfig;

describe('test index-route api', () => {
  beforeEach(() => {
    pgQueryMock.mockClear();
    pgClientQueryMock.mockClear();
  });

  describe('unique field routes (primaryKey / unique)', () => {
    test('should return 200 with a single record for primaryKey lookup', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({
          rows: [{id: 42, name: 'Alice', email: 'alice@example.com'}],
          rowCount: 1,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, uniqueFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/id/42',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data.data).toEqual({
        id: 42,
        name: 'Alice',
        email: 'alice@example.com',
      });

      await fastify.close();
    });

    test('should build correct SQL with LIMIT 1 for primaryKey field', async () => {
      const fastify = await createTestApp(pgConfig, uniqueFieldModel);

      await fastify.inject({method: 'GET', url: '/v1/users/id/5'});

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "name", "email" FROM "users" WHERE "id" = $1 LIMIT $2;',
        [5, 1],
      );

      await fastify.close();
    });

    test('should return null in data when no record is found for a unique field', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, uniqueFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/id/999',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toBeNull();

      await fastify.close();
    });

    test('should not include pagination in response for unique field', async () => {
      const fastify = await createTestApp(pgConfig, uniqueFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/id/1',
      });

      expect(response.json().data).not.toHaveProperty('pagination');

      await fastify.close();
    });

    test('should also register route for a unique (non-PK) field', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({
          rows: [{id: 1, email: 'bob@example.com'}],
          rowCount: 1,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, uniqueNonPkModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/email/bob@example.com',
      });

      expect(response.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "email" FROM "users" WHERE "email" = $1 LIMIT $2;',
        ['bob@example.com', 1],
      );

      await fastify.close();
    });

    test('should include correct message in the response for unique field', async () => {
      const fastify = await createTestApp(pgConfig, uniqueFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/id/1',
      });

      expect(response.json().message).toBe(
        'Successfully retrieved records from the users table',
      );

      await fastify.close();
    });
  });

  describe('indexable field routes (non-unique, returns array)', () => {
    test('should return 200 with an array of records for an indexable field', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [{total: 2}]})
        .mockResolvedValueOnce({
          rows: [
            {id: 1, category: 'tech', title: 'Post A'},
            {id: 2, category: 'tech', title: 'Post B'},
          ],
          rowCount: 2,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toEqual([
        {id: 1, category: 'tech', title: 'Post A'},
        {id: 2, category: 'tech', title: 'Post B'},
      ]);

      await fastify.close();
    });

    test('should build correct SQL with WHERE + LIMIT/OFFSET for indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 LIMIT $2 OFFSET $3;',
        ['tech', 20, 0],
      );

      await fastify.close();
    });

    test('should include pagination in the response for an indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?page=2&limit=15',
      });

      expect(response.json().data.pagination).toEqual({
        page: 2,
        limit: 15,
        total: 0,
        totalPages: 0,
      });

      await fastify.close();
    });

    test('should use custom page and limit in SQL for indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?page=3&limit=10',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 LIMIT $2 OFFSET $3;',
        ['tech', 10, 20], // offset = (3-1) * 10 = 20
      );

      await fastify.close();
    });

    test('should apply additional _eq filter on top of the path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?title_eq=Post+A',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"category" = $1');
      expect(callArgs[0]).toContain('"title" = $2');
      expect(callArgs[0]).toContain('AND');

      await fastify.close();
    });

    test('should apply ORDER BY ASC for indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?orderBy=title',
      });

      expect(response.statusCode).toBe(200);
      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('ORDER BY "title" ASC');

      await fastify.close();
    });

    test('should apply ORDER BY DESC for indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?orderBy=category&orderDir=desc',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('ORDER BY "category" DESC');

      await fastify.close();
    });

    test('should return empty array when no rows match for an indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/nonexistent',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toEqual([]);

      await fastify.close();
    });

    test('should fallback to empty array when SELECT returns no rows property for indexable field', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [{total: 0}]})
        .mockResolvedValueOnce({}) // no rows property
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toEqual([]);

      await fastify.close();
    });

    test('should apply _lt filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_lt=100',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 AND "id" < $2 LIMIT $3 OFFSET $4;',
        ['tech', 100, 20, 0],
      );

      await fastify.close();
    });

    test('should apply _ne filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_ne=99',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 AND "id" != $2 LIMIT $3 OFFSET $4;',
        ['tech', 99, 20, 0],
      );

      await fastify.close();
    });

    test('should apply _lte filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_lte=50',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 AND "id" <= $2 LIMIT $3 OFFSET $4;',
        ['tech', 50, 20, 0],
      );

      await fastify.close();
    });

    test('should apply _gt filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_gt=10',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 AND "id" > $2 LIMIT $3 OFFSET $4;',
        ['tech', 10, 20, 0],
      );

      await fastify.close();
    });

    test('should apply _gte filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_gte=1',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 AND "id" >= $2 LIMIT $3 OFFSET $4;',
        ['tech', 1, 20, 0],
      );

      await fastify.close();
    });

    test('should apply _in filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_in=1,2,3',
      });

      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "category", "title" FROM "posts" WHERE "category" = $1 AND "id" IN ($2, $3, $4) LIMIT $5 OFFSET $6;',
        ['tech', 1, 2, 3, 20, 0],
      );

      await fastify.close();
    });

    test('should combine path param with multiple query filters', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech?id_gt=10&title_eq=Hello',
      });

      const callArgs = pgClientQueryMock.mock.calls[2];
      expect(callArgs[0]).toContain('"category" = $1');
      expect(callArgs[0]).toContain('"id" > $2');
      expect(callArgs[0]).toContain('"title" = $3');
      expect(callArgs[0]).toContain('AND');
      expect(callArgs[1]).toEqual(['tech', 10, 'Hello', 20, 0]);

      await fastify.close();
    });
  });

  describe('mixed model (unique + indexable fields)', () => {
    test('should register separate routes for unique and indexable fields', async () => {
      const fastify = await createTestApp(pgConfig, mixedFieldModel);

      // unique route: /articles/id/:id
      const byId = await fastify.inject({
        method: 'GET',
        url: '/v1/articles/id/1',
      });
      expect(byId.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "slug", "tag" FROM "articles" WHERE "id" = $1 LIMIT $2;',
        [1, 1],
      );

      pgClientQueryMock.mockClear();

      // unique route: /articles/slug/:slug
      const bySlug = await fastify.inject({
        method: 'GET',
        url: '/v1/articles/slug/my-article',
      });
      expect(bySlug.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "slug", "tag" FROM "articles" WHERE "slug" = $1 LIMIT $2;',
        ['my-article', 1],
      );

      pgClientQueryMock.mockClear();

      // indexable route: /articles/tag/:tag
      const byTag = await fastify.inject({
        method: 'GET',
        url: '/v1/articles/tag/news',
      });
      expect(byTag.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        3,
        'SELECT "id", "slug", "tag" FROM "articles" WHERE "tag" = $1 LIMIT $2 OFFSET $3;',
        ['news', 20, 0],
      );

      await fastify.close();
    });
  });

  describe('error handling', () => {
    test('should return 404 when the index API is disabled via config', async () => {
      const fastify = await createTestApp(pgConfig, uniqueFieldModel, {
        'model.v1.users.id.index': {enabled: false},
      });

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/id/42',
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();
      await fastify.close();
    });

    test('should return 500 when database query throws for unique field', async () => {
      const fastify = await createTestApp(pgConfig, uniqueFieldModel);
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockRejectedValueOnce(new Error('DB connection lost'));

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/users/id/1',
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should return 500 when database query throws for indexable field', async () => {
      const fastify = await createTestApp(pgConfig, indexableFieldModel);
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockRejectedValueOnce(new Error('DB down'));

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech',
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should handle rollback failure for indexable field query', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockRejectedValueOnce(new Error('Count failed')) // COUNT fails
        .mockRejectedValueOnce(new Error('Rollback failed')); // ROLLBACK fails

      const fastify = await createTestApp(pgConfig, indexableFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/posts/category/tech',
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });
  });

  describe('edge cases', () => {
    test('should return 404 when model has no index-eligible fields', async () => {
      const fastify = await createTestApp(pgConfig, noIndexFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/logs/message/hello',
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });

    test('should return 404 for a completely unknown model', async () => {
      const fastify = await createTestApp(pgConfig, uniqueFieldModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/nonexistent/id/1',
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });
  });

  describe('authentication', () => {
    const authMembersModel: Record<string, ModelConfig> = {
      members: {
        fields: {
          id: {type: 'integer', primaryKey: true, apis: ['index']},
          name: {type: 'string'},
          email: {type: 'string'},
        },
      },
    };
    const apisConfig = {
      'model.v1.members.id.index': {
        enabled: true,
        authorization: true,
      },
    };

    test('should return 401 when auth is enabled and no token is provided', async () => {
      const fastify = await createTestApp(
        pgConfig,
        authMembersModel,
        apisConfig,
        undefined,
        upAuthConfig,
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/members/id/42',
      });

      expect(response.statusCode).toBe(401);
      await fastify.close();
    });

    test('should return 200 when auth is enabled and valid token is provided', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({
          rows: [{id: 42, name: 'Alice', email: 'alice@example.com'}],
          rowCount: 1,
        })
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(
        pgConfig,
        authMembersModel,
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
        url: '/v1/members/id/42',
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data.id).toBe(42);
      await fastify.close();
    });
  });

  describe('API variants', () => {
    test('should register additional variant endpoint when apiVariants is configured', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({
          rows: [{id: 42, name: 'Alice', email: 'alice@example.com'}],
          rowCount: 1,
        }) // SELECT
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(
        pgConfig,
        uniqueFieldModel,
        undefined,
        undefined,
        undefined,
        {
          'model.v1.users.id.index': {
            variants: ['admin'],
          },
        },
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/admin/users/id/42',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data.data).toEqual({
        id: 42,
        name: 'Alice',
        email: 'alice@example.com',
      });

      await fastify.close();
    });

    test('should not register variant endpoint when disabled in apis config', async () => {
      const fastify = await createTestApp(
        pgConfig,
        uniqueFieldModel,
        {
          'model.admin.users.id.index': {
            enabled: false,
          },
        },
        undefined,
        undefined,
        {
          'model.v1.users.id.index': {
            variants: ['admin'],
          },
        },
      );

      const response = await fastify.inject({
        method: 'GET',
        url: '/admin/users/id/42',
      });

      expect(response.statusCode).toBe(404);

      await fastify.close();
    });
  });

  describe('query filters and server-side params on unique index routes', () => {
    const sspTodosModel: Record<string, ModelConfig> = {
      todos: {
        fields: {
          id: {type: 'integer', primaryKey: true, apis: ['index']},
          slug: {type: 'string', unique: true, apis: ['index']},
          title: {type: 'string', query: ['eq']},
          user_id: {type: 'integer', query: ['eq']},
          secretNote: {type: 'string', secret: true, query: ['eq']},
        },
      },
    };

    const sspApis: ApisConfig = {
      'model.v1.todos.id.index': {
        enabled: true,
        authorization: true,
        serverSideParams: [
          {type: 'query', name: 'user_id_eq', value: '[[userId]]'},
        ],
      },
      'model.v1.todos.slug.index': {
        enabled: true,
        authorization: true,
        serverSideParams: [
          {type: 'query', name: 'user_id_eq', value: '[[userId]]'},
        ],
      },
    };

    test('should apply query SSP to WHERE clause on primaryKey index route', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({
          rows: [{id: 42, slug: 'my-todo', title: 'Task', user_id: 7}],
          rowCount: 1,
        }) // SELECT
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(
        pgConfig,
        sspTodosModel,
        sspApis,
        undefined,
        upAuthConfig,
      );
      const token = mockAuthSession(fastify, {
        id: 7,
        email: 'alice@example.com',
      });

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/todos/id/42',
        headers: {authorization: `Bearer ${token}`},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toEqual({
        id: 42,
        slug: 'my-todo',
        title: 'Task',
        user_id: 7,
      });
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "slug", "title", "user_id" FROM "todos" WHERE "id" = $1 AND "user_id" = $2 LIMIT $3;',
        [42, 7, 1],
      );

      await fastify.close();
    });

    test('should apply query SSP to WHERE clause on unique (non-PK) index route', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // SELECT (other user record)
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(
        pgConfig,
        sspTodosModel,
        sspApis,
        undefined,
        upAuthConfig,
      );
      const token = mockAuthSession(fastify, {
        id: 7,
        email: 'alice@example.com',
      });

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/todos/slug/secret-slug',
        headers: {authorization: `Bearer ${token}`},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.data).toBeNull();
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "slug", "title", "user_id" FROM "todos" WHERE "slug" = $1 AND "user_id" = $2 LIMIT $3;',
        ['secret-slug', 7, 1],
      );

      await fastify.close();
    });

    test('should override spoofed SSP and apply valid client query filters on unique index route', async () => {
      const fastify = await createTestApp(
        pgConfig,
        sspTodosModel,
        sspApis,
        undefined,
        upAuthConfig,
      );
      const token = mockAuthSession(fastify, {
        id: 7,
        email: 'alice@example.com',
      });

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/todos/id/42?user_id_eq=999&title_eq=Task',
        headers: {authorization: `Bearer ${token}`},
      });

      expect(response.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "slug", "title", "user_id" FROM "todos" WHERE "id" = $1 AND "title" = $2 AND "user_id" = $3 LIMIT $4;',
        [42, 'Task', 7, 1],
      );

      await fastify.close();
    });

    test('should apply client query filters on unique index route without query SSP', async () => {
      const fastify = await createTestApp(pgConfig, sspTodosModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/todos/id/42?user_id_eq=999&title_eq=foo&secretNote_eq=hidden',
      });

      expect(response.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenNthCalledWith(
        2,
        'SELECT "id", "slug", "title", "user_id" FROM "todos" WHERE "id" = $1 AND "user_id" = $2 AND "title" = $3 LIMIT $4;',
        [42, 999, 'foo', 1],
      );

      await fastify.close();
    });

    test('should reject invalid query param type with 400 on unique index route', async () => {
      const fastify = await createTestApp(pgConfig, sspTodosModel);

      const response = await fastify.inject({
        method: 'GET',
        url: '/v1/todos/id/42?user_id_eq=not-an-integer',
      });

      expect(response.statusCode).toBe(400);
      expect(pgClientQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });
  });
});
