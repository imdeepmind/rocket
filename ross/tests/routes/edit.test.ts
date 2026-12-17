import {beforeEach, describe, expect, test} from 'vitest';

import {ApisConfig, ModelConfig} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';
import {
  pgClientQueryMock,
  pgQueryMock,
  sqlitePrepareMock,
  sqliteRunMock,
} from '@tests/helpers/db-mocks';
import {
  createTestApp,
  mockAuthSession,
  pgConfig,
  sqliteConfig,
} from '@tests/helpers/test-app';

const upAuthConfig = betterAuthConfig;

const defaultEditModel: Record<string, ModelConfig> = {
  users: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        apis: ['edit'],
      },
      name: {type: 'string'},
      email: {type: 'string'},
    },
  },
};

const nonUniqueEditModel: Record<string, ModelConfig> = {
  tasks: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        query: ['lt', 'lte', 'gt', 'gte', 'in', 'ne', 'not_in'],
      },
      status: {
        type: 'string',
        apis: ['edit'],
        query: ['eq', 'lt', 'ne'], // Non-unique identifier
      },
      title: {type: 'string', query: ['eq']},
    },
  },
};

const validatedEditModel: Record<string, ModelConfig> = {
  posts: {
    validation: {
      type: 'object',
      properties: {
        title: {type: 'string'},
        content: {type: 'string'},
      },
      required: ['title', 'content'],
    },
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        apis: ['edit'],
      },
      title: {type: 'string'},
      content: {type: 'string'},
    },
  },
};

const timestampEditModel: Record<string, ModelConfig> = {
  users: {
    fields: {
      id: {
        type: 'integer',
        primaryKey: true,
        apis: ['edit'],
      },
      name: {type: 'string'},
      created_at: {type: 'datetime'},
      updated_at: {type: 'datetime'},
    },
  },
};

describe('test edit api', () => {
  beforeEach(() => {
    pgQueryMock.mockClear();
    pgClientQueryMock.mockClear();
    sqlitePrepareMock.mockClear();
    sqliteRunMock.mockReset();
  });

  describe('PATCH partial updates', () => {
    test('should return 200 on successful PATCH update', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {
          name: 'Bob',
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data).toEqual({name: 'Bob'});
      expect(response.json().message).toBe(
        'Successfully updated records in the users table',
      );

      await fastify.close();
    });

    test('should build the correct UPDATE SQL for PATCH', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/5',
        payload: {
          email: 'bob@example.com',
          name: 'Bob',
        },
      });

      const callArgs = pgClientQueryMock.mock.calls[1];
      // Note: order of keys is not guaranteed by Object.keys, but usually preserved
      expect(callArgs[0]).toMatch(
        /UPDATE "users" SET ".*" = \$1, ".*" = \$2 WHERE "id" = \$3/,
      );
      expect(callArgs[1].length).toBe(3);
      expect(callArgs[1]).toContain(5); // The id path param should be the last param

      await fastify.close();
    });

    test('should return 400 when body is empty', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {},
      });

      expect(response.statusCode).toBe(400);

      await fastify.close();
    });

    test('should remove the identifying field from the body if mistakenly provided', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {
          id: 999, // User trying to edit the ID
          name: 'Alice',
        },
      });

      // The update query should only set "name"
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "users" SET "name" = $1 WHERE "id" = $2',
        ['Alice', 1],
      );

      await fastify.close();
    });
  });

  describe('PUT complete updates', () => {
    test('should return 200 on successful PUT update with all required fields', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/users/id/1',
        payload: {
          name: 'Charlie',
          email: 'charlie@example.com',
        },
      });

      expect(response.statusCode).toBe(200);

      await fastify.close();
    });

    test('should return 400 if a required field is missing in PUT request', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/users/id/1',
        payload: {
          name: 'Charlie',
          // email is missing, but required for PUT
        },
      });

      expect(response.statusCode).toBe(400);

      await fastify.close();
    });
  });

  describe('custom validation logic', () => {
    test('should respect custom model validation for PUT', async () => {
      const fastify = await createTestApp(pgConfig, validatedEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/posts/id/1',
        payload: {
          title: 'Title',
          // content is missing, validation requires both
        },
      });

      expect(response.statusCode).toBe(400);

      await fastify.close();
    });

    test('should allow partial custom validation for PATCH (required removed)', async () => {
      const fastify = await createTestApp(pgConfig, validatedEditModel);

      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/posts/id/1',
        payload: {
          title: 'Only Title', // content is missing, but PATCH removes required array
        },
      });

      expect(response.statusCode).toBe(200);

      await fastify.close();
    });

    test('should handle a custom validation schema without properties', async () => {
      const bareValidationModel: Record<string, ModelConfig> = {
        users: {
          fields: {
            id: {type: 'integer', primaryKey: true, apis: ['edit']},
            name: {type: 'string'},
          },
          validation: {type: 'object'},
        },
      };
      const fastify = await createTestApp(pgConfig, bareValidationModel);

      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(200);

      await fastify.close();
    });
  });

  describe('custom validation with datetime fields', () => {
    const datetimeValidationModel: Record<string, ModelConfig> = {
      tasks: {
        validation: {
          type: 'object',
          properties: {
            title: {type: 'string'},
            dueAt: {type: 'date-time'},
          },
        },
        fields: {
          id: {
            type: 'integer',
            primaryKey: true,
            apis: ['edit'],
          },
          title: {type: 'string'},
          dueAt: {type: 'datetime'},
        },
      },
    };

    test('should accept a valid date-time in PATCH request', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, datetimeValidationModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/id/1',
        payload: {dueAt: '2026-08-01T10:00:00Z'},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data).toEqual({dueAt: '2026-08-01T10:00:00Z'});

      await fastify.close();
    });

    test('should reject an invalid date-time in PATCH request', async () => {
      const fastify = await createTestApp(pgConfig, datetimeValidationModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/id/1',
        payload: {dueAt: 'not-a-date'},
      });

      expect(response.statusCode).toBe(400);
      expect(pgClientQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });

    test('should reject an invalid date-time in PUT request', async () => {
      const fastify = await createTestApp(pgConfig, datetimeValidationModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/tasks/id/1',
        payload: {dueAt: 'not-a-date'},
      });

      expect(response.statusCode).toBe(400);
      expect(pgClientQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });
  });

  describe('custom validation schema mutation', () => {
    test('should preserve managed timestamp properties in the loaded config', async () => {
      const validationModel: Record<string, ModelConfig> = {
        users: {
          validation: {
            type: 'object',
            properties: {
              name: {type: 'string'},
              created_at: {type: 'datetime'},
              updated_at: {type: 'datetime'},
            },
            required: ['name', 'created_at', 'updated_at'],
          },
          fields: {
            id: {type: 'integer', primaryKey: true, apis: ['edit']},
            name: {type: 'string'},
            created_at: {type: 'datetime'},
            updated_at: {type: 'datetime'},
          },
        },
      };

      const fastify = await createTestApp(pgConfig, validationModel);

      const resolvedValidation = fastify.appConfig.data.models.users
        .validation as {
        properties: Record<string, unknown>;
        required: string[];
      };

      expect(resolvedValidation.properties).toHaveProperty('created_at');
      expect(resolvedValidation.properties).toHaveProperty('updated_at');
      expect(resolvedValidation.required).toEqual([
        'name',
        'created_at',
        'updated_at',
      ]);

      await fastify.close();
    });
  });

  describe('enum field validation', () => {
    const enumEditModel: Record<string, ModelConfig> = {
      tasks: {
        fields: {
          id: {
            type: 'integer',
            primaryKey: true,
            apis: ['edit'],
          },
          status: {
            type: 'enum',
            values: ['pending', 'in_progress', 'done'],
          },
        },
      },
    };

    test('should accept valid enum value in PUT request', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [], rowCount: 1})
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, enumEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/tasks/id/1',
        payload: {status: 'in_progress'},
      });

      expect(response.statusCode).toBe(200);

      await fastify.close();
    });

    test('should reject invalid enum value in PUT request', async () => {
      const fastify = await createTestApp(pgConfig, enumEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/tasks/id/1',
        payload: {status: 'cancelled'},
      });

      expect(response.statusCode).toBe(400);
      expect(pgClientQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });

    test('should accept valid enum value in PATCH request', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0})
        .mockResolvedValueOnce({rows: [], rowCount: 1})
        .mockResolvedValueOnce({rows: [], rowCount: 0});

      const fastify = await createTestApp(pgConfig, enumEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/id/1',
        payload: {status: 'done'},
      });

      expect(response.statusCode).toBe(200);

      await fastify.close();
    });

    test('should reject invalid enum value in PATCH request', async () => {
      const fastify = await createTestApp(pgConfig, enumEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/id/1',
        payload: {status: 'unknown_status'},
      });

      expect(response.statusCode).toBe(400);
      expect(pgClientQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });
  });

  describe('filtering on non-unique edit routes', () => {
    test('should apply query filters to WHERE clause', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?id_lt=10', // editing tasks with status pending AND id < 10
        payload: {
          title: 'Urgent Pending Task',
        },
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2 AND "id" < $3',
        ['Urgent Pending Task', 'pending', 10],
      );

      await fastify.close();
    });

    test('should apply _lte filter to WHERE clause', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?id_lte=5',
        payload: {title: 'Update'},
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2 AND "id" <= $3',
        ['Update', 'pending', 5],
      );

      await fastify.close();
    });

    test('should apply _gt filter to WHERE clause', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?id_gt=1',
        payload: {title: 'Update'},
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2 AND "id" > $3',
        ['Update', 'pending', 1],
      );

      await fastify.close();
    });

    test('should apply _gte filter to WHERE clause', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?id_gte=2',
        payload: {title: 'Update'},
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2 AND "id" >= $3',
        ['Update', 'pending', 2],
      );

      await fastify.close();
    });

    test('should ignore pagination and sorting params in the query string', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?page=1&limit=10&orderBy=id&orderDir=asc',
        payload: {
          title: 'Ignored Params Task',
        },
      });

      // Query should not include page, limit, or order stuff in WHERE
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2',
        ['Ignored Params Task', 'pending'],
      );

      await fastify.close();
    });

    test('should apply _ne filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?id_ne=10',
        payload: {title: 'Update'},
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2 AND "id" != $3',
        ['Update', 'pending', 10],
      );

      await fastify.close();
    });

    test('should apply _not_in filter alongside path param', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?id_not_in=1,2,3',
        payload: {title: 'Update'},
      });

      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "tasks" SET "title" = $1 WHERE "status" = $2 AND "id" NOT IN ($3, $4, $5)',
        ['Update', 'pending', 1, 2, 3],
      );

      await fastify.close();
    });

    test('should apply multiple filter params (_eq, _in)', async () => {
      const fastify = await createTestApp(pgConfig, nonUniqueEditModel);

      await fastify.inject({
        method: 'PATCH',
        url: '/v1/tasks/status/pending?title_eq=foo&id_in=1,2,3',
        payload: {
          title: 'Bulk updated foo',
        },
      });

      const callArgs = pgClientQueryMock.mock.calls[1];
      expect(callArgs[0]).toContain(
        'WHERE "status" = $2 AND "title" = $3 AND "id" IN ($4, $5, $6)',
      );

      await fastify.close();
    });
  });

  describe('timestamps', () => {
    test('should append updated_at = now() when the model has updated_at field', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, timestampEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(200);

      const updateCall = pgClientQueryMock.mock.calls.find(
        (call: unknown[]) =>
          typeof call[0] === 'string' && (call[0] as string).includes('UPDATE'),
      );
      expect(updateCall).toBeDefined();
      const updateQuery = (updateCall as [string, unknown[]])[0] as string;
      expect(updateQuery).toContain('"updated_at" = now()');

      await fastify.close();
    });

    test('should override user-supplied updated_at with current timestamp', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, timestampEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob', updated_at: '1990-01-01T00:00:00.000Z'},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data).toEqual({name: 'Bob'});

      const updateCall = pgClientQueryMock.mock.calls.find(
        (call: unknown[]) =>
          typeof call[0] === 'string' && (call[0] as string).includes('UPDATE'),
      );
      const [updateQuery, updateValues] = updateCall as [string, unknown[]];
      expect(updateQuery).toContain('"name" = $1');
      expect(updateQuery).toContain('"updated_at" = now()');
      expect(updateQuery).not.toContain('"updated_at" = $');
      expect(updateQuery).toMatch(/WHERE "id" = \$2/);
      expect(updateValues).toEqual(['Bob', 1]);

      await fastify.close();
    });

    test('should append sqlite datetime expression for updated_at on sqlite engine', async () => {
      sqliteRunMock.mockReturnValue({changes: 1});

      const fastify = await createTestApp(sqliteConfig, timestampEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(200);

      const updateCall = sqlitePrepareMock.mock.calls.find(call => {
        const [sql] = call;
        return typeof sql === 'string' && (sql as string).includes('UPDATE');
      });
      expect(updateCall).toBeDefined();
      const updateQuery = (updateCall as [string, unknown[]])[0] as string;
      expect(updateQuery).toContain('"updated_at" = (datetime(\'now\'))');

      await fastify.close();
    });

    test('should strip user-supplied created_at from the update', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, timestampEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob', created_at: '1990-01-01T00:00:00.000Z'},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data).toEqual({name: 'Bob'});

      const updateCall = pgClientQueryMock.mock.calls.find(
        (call: unknown[]) =>
          typeof call[0] === 'string' && (call[0] as string).includes('UPDATE'),
      );
      const [updateQuery, updateValues] = updateCall as [string, unknown[]];
      expect(updateQuery).not.toContain('"created_at"');
      expect(updateQuery).toContain('"name" = $1');
      expect(updateQuery).toContain('"updated_at" = now()');
      expect(updateValues).toEqual(['Bob', 1]);

      await fastify.close();
    });

    test('should strip managed timestamps from updates when a custom validation schema is used', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const validationModel: Record<string, ModelConfig> = {
        users: {
          fields: {
            id: {type: 'integer', primaryKey: true, apis: ['edit']},
            name: {type: 'string'},
            created_at: {type: 'datetime'},
          },
          validation: {
            type: 'object',
            properties: {
              name: {type: 'string'},
              created_at: {type: 'datetime'},
            },
            additionalProperties: true,
          },
        },
      };
      const fastify = await createTestApp(pgConfig, validationModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob', created_at: '1990-01-01T00:00:00.000Z'},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data).toEqual({name: 'Bob'});

      const updateCall = pgClientQueryMock.mock.calls.find(
        (call: unknown[]) =>
          typeof call[0] === 'string' && (call[0] as string).includes('UPDATE'),
      );
      const [updateQuery, updateValues] = updateCall as [string, unknown[]];
      expect(updateQuery).not.toContain('"created_at"');
      expect(updateQuery).toContain('"name" = $1');
      expect(updateValues).toEqual(['Bob', 1]);

      await fastify.close();
    });

    test('should write secret fields to the database but exclude them from the response', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const secretEditModel: Record<string, ModelConfig> = {
        users: {
          fields: {
            id: {type: 'integer', primaryKey: true, apis: ['edit']},
            name: {type: 'string'},
            api_key: {type: 'string', secret: true},
          },
        },
      };
      const fastify = await createTestApp(pgConfig, secretEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob', api_key: 'sk-1'},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data).toEqual({name: 'Bob'});

      const updateCall = pgClientQueryMock.mock.calls.find(
        (call: unknown[]) =>
          typeof call[0] === 'string' && (call[0] as string).includes('UPDATE'),
      );
      const [updateQuery] = updateCall as [string, unknown[]];
      expect(updateQuery).toContain('"api_key" = $');
      expect(updateQuery).toContain('"name" = $1');

      await fastify.close();
    });
  });

  describe('error handling / edge cases', () => {
    test('should return 404 when PATCH updates zero rows (record not found)', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/999',
        payload: {name: 'Nobody'},
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().message).toBe(
        'No users record found matching the given criteria',
      );

      await fastify.close();
    });

    test('should return 404 when PUT updates zero rows (record not found)', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/users/id/999',
        payload: {name: 'Nobody', email: 'nobody@example.com'},
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().message).toBe(
        'No users record found matching the given criteria',
      );

      await fastify.close();
    });

    test('should return 200 when PATCH updates a record successfully', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Found'},
      });

      expect(response.statusCode).toBe(200);

      await fastify.close();
    });

    test('should return 404 when the edit API is disabled via config', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel, {
        'model.v1.users.id.edit': {enabled: false},
      });

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(404);
      expect(pgQueryMock).not.toHaveBeenCalled();
      await fastify.close();
    });

    test('should return 400 for unknown keys in body (schema rejects them)', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {
          unknownField: 'value',
        },
      });

      // with additionalProperties: false, Fastify rejects the request with 400
      expect(response.statusCode).toBe(400);
      const json = response.json();
      expect(json.message || json.error).toBeDefined();

      await fastify.close();
    });

    test('should return 404 for fields without editable operation', async () => {
      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/name/Alice', // name is not editable identifying field
        payload: {
          email: 'alice@example.com',
        },
      });

      expect(response.statusCode).toBe(404);

      await fastify.close();
    });
  });

  describe('error handling during database operations', () => {
    test('should return 500 when UPDATE query fails after BEGIN (PATCH)', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN succeeds
        .mockRejectedValueOnce(new Error('Update failed')) // UPDATE fails
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // ROLLBACK succeeds

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should handle rollback failure gracefully after UPDATE error (PATCH)', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN succeeds
        .mockRejectedValueOnce(new Error('Update failed')) // UPDATE fails
        .mockRejectedValueOnce(new Error('Rollback failed')); // ROLLBACK fails

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should return 500 when UPDATE query fails after BEGIN (PUT)', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN succeeds
        .mockRejectedValueOnce(new Error('Update failed')) // UPDATE fails
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // ROLLBACK succeeds

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/users/id/1',
        payload: {name: 'Bob', email: 'bob@example.com'},
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });

    test('should return 500 when BEGIN itself fails (PATCH)', async () => {
      pgClientQueryMock.mockRejectedValueOnce(new Error('BEGIN failed')); // BEGIN fails

      const fastify = await createTestApp(pgConfig, defaultEditModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(500);

      await fastify.close();
    });
  });

  describe('authentication', () => {
    const authMembersModel: Record<string, ModelConfig> = {
      members: {
        fields: {
          id: {type: 'integer', primaryKey: true, apis: ['edit']},
          name: {type: 'string', nullable: false},
          email: {type: 'string', nullable: false},
        },
      },
    };
    const apisConfig = {
      'model.v1.members.id.edit': {
        enabled: true,
        authorization: true,
      },
    };

    test('should return 401 when auth is enabled and no token is provided (PATCH)', async () => {
      const fastify = await createTestApp(
        pgConfig,
        authMembersModel,
        apisConfig,
        undefined,
        upAuthConfig,
      );

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/members/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(401);
      await fastify.close();
    });

    test('should return 401 when auth is enabled and no token is provided (PUT)', async () => {
      const fastify = await createTestApp(
        pgConfig,
        authMembersModel,
        apisConfig,
        undefined,
        upAuthConfig,
      );

      const response = await fastify.inject({
        method: 'PUT',
        url: '/v1/members/id/1',
        payload: {name: 'Bob', email: 'bob@example.com'},
      });

      expect(response.statusCode).toBe(401);
      await fastify.close();
    });

    test('should return 200 when auth is enabled and valid token is provided (PATCH)', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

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
        method: 'PATCH',
        url: '/v1/members/id/1',
        headers: {
          authorization: `Bearer ${token}`,
        },
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(200);
      await fastify.close();
    });
  });

  describe('API variants', () => {
    test('should register additional variant endpoint when apiVariants is configured', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(
        pgConfig,
        defaultEditModel,
        undefined,
        undefined,
        undefined,
        {
          'model.v1.users.id.edit': {
            variants: ['admin'],
          },
        },
      );

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/admin/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).not.toHaveProperty('raw_data');
      expect(response.json().data).toEqual({name: 'Bob'});

      await fastify.close();
    });

    test('should not register variant endpoint when disabled in apis config', async () => {
      const fastify = await createTestApp(
        pgConfig,
        defaultEditModel,
        {
          'model.admin.users.id.edit': {
            enabled: false,
          },
        },
        undefined,
        undefined,
        {
          'model.v1.users.id.edit': {
            variants: ['admin'],
          },
        },
      );

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/admin/users/id/1',
        payload: {name: 'Bob'},
      });

      expect(response.statusCode).toBe(404);

      await fastify.close();
    });
  });

  describe('query filters and server-side params on unique edit routes', () => {
    const sspTodosModel: Record<string, ModelConfig> = {
      todos: {
        fields: {
          id: {type: 'integer', primaryKey: true, apis: ['edit']},
          slug: {type: 'string', unique: true, apis: ['edit']},
          title: {type: 'string', query: ['eq']},
          user_id: {type: 'integer', query: ['eq']},
          secretNote: {type: 'string', secret: true, query: ['eq']},
        },
      },
    };

    const sspApis: ApisConfig = {
      'model.v1.todos.id.edit': {
        enabled: true,
        authorization: true,
        serverSideParams: [
          {type: 'query', name: 'user_id_eq', value: '[[userId]]'},
        ],
      },
      'model.v1.todos.slug.edit': {
        enabled: true,
        authorization: true,
        serverSideParams: [
          {type: 'query', name: 'user_id_eq', value: '[[userId]]'},
        ],
      },
    };

    test('should apply query SSP to WHERE clause on primaryKey PATCH route', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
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
        method: 'PATCH',
        url: '/v1/todos/id/42',
        headers: {authorization: `Bearer ${token}`},
        payload: {title: 'Updated'},
      });

      expect(response.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "todos" SET "title" = $1 WHERE "id" = $2 AND "user_id" = $3',
        ['Updated', 42, 7],
      );

      await fastify.close();
    });

    test('should apply query SSP to WHERE clause on unique (non-PK) PUT route and return 404 when unowned', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // UPDATE (0 rows affected)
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
        method: 'PUT',
        url: '/v1/todos/slug/other-todo',
        headers: {authorization: `Bearer ${token}`},
        payload: {id: 42, title: 'Hijack', user_id: 7, secretNote: 'note'},
      });

      expect(response.statusCode).toBe(404);
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "todos" SET "id" = $1, "title" = $2, "user_id" = $3, "secretNote" = $4 WHERE "slug" = $5 AND "user_id" = $6',
        [42, 'Hijack', 7, 'note', 'other-todo', 7],
      );

      await fastify.close();
    });

    test('should override spoofed SSP and apply valid client query filters on unique edit route', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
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
        method: 'PATCH',
        url: '/v1/todos/id/42?user_id_eq=999&title_eq=other',
        headers: {authorization: `Bearer ${token}`},
        payload: {title: 'Updated'},
      });

      expect(response.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "todos" SET "title" = $1 WHERE "id" = $2 AND "title" = $3 AND "user_id" = $4',
        ['Updated', 42, 'other', 7],
      );

      await fastify.close();
    });

    test('should apply client query filters on unique edit route without query SSP', async () => {
      pgClientQueryMock
        .mockResolvedValueOnce({rows: [], rowCount: 0}) // BEGIN
        .mockResolvedValueOnce({rows: [], rowCount: 1}) // UPDATE
        .mockResolvedValueOnce({rows: [], rowCount: 0}); // COMMIT

      const fastify = await createTestApp(pgConfig, sspTodosModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/todos/id/42?user_id_eq=999&title_eq=foo&secretNote_eq=hidden',
        payload: {title: 'Updated'},
      });

      expect(response.statusCode).toBe(200);
      expect(pgClientQueryMock).toHaveBeenCalledWith(
        'UPDATE "todos" SET "title" = $1 WHERE "id" = $2 AND "user_id" = $3 AND "title" = $4',
        ['Updated', 42, 999, 'foo'],
      );

      await fastify.close();
    });

    test('should reject invalid query param type with 400 on unique edit route', async () => {
      const fastify = await createTestApp(pgConfig, sspTodosModel);

      const response = await fastify.inject({
        method: 'PATCH',
        url: '/v1/todos/id/42?user_id_eq=not-an-integer',
        payload: {title: 'Updated'},
      });

      expect(response.statusCode).toBe(400);
      expect(pgClientQueryMock).not.toHaveBeenCalled();

      await fastify.close();
    });
  });
});
