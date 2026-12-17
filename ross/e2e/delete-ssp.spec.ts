import {expect, test} from '@playwright/test';

import {AppConfigInput} from '@/interfaces/config';

import {createE2EServer, E2EServer, stubE2ESession} from './helpers/server';

const deleteSspE2EConfig: AppConfigInput = {
  application: {
    name: 'Rocket E2E - Delete SSP',
    baseURL: 'http://localhost:3000',
    logLevel: 'warn',
  },
  infrastructure: {
    database: {
      engine: 'sqlite',
      connection: {
        url: './e2e/.data/test-delete-ssp.db',
      },
    },
  },
  integrations: {
    email: {
      provider: 'sendgrid',
      config: {
        apiKey: 'SG.e2e-test-key',
        fromEmail: 'noreply@example.com',
      },
    },
  },
  authentication: {
    enabled: true,
    secret: 'super-secret-jwt-key-for-delete-ssp-testing-32chars',
    delivery: 'both',
    providers: {
      emailAndPassword: {
        enabled: true,
        requireEmailVerification: true,
      },
    },
  },
  data: {
    models: {
      todos: {
        fields: {
          id: {
            type: 'integer',
            primaryKey: true,
            autoIncrement: true,
            nullable: false,
            apis: ['index', 'edit', 'delete'],
          },
          title: {
            type: 'string',
            nullable: false,
            query: ['eq'],
          },
          status: {
            type: 'string',
            nullable: false,
            apis: ['delete'],
            query: ['eq'],
          },
          owner_id: {
            type: 'integer',
            nullable: false,
            query: ['eq'],
          },
        },
      },
    },
  },
  apis: {
    'model.v1.todos.id.index': {
      enabled: true,
      authorization: true,
      serverSideParams: [
        {
          name: 'owner_id_eq',
          type: 'query',
          value: '[[userId]]',
        },
      ],
    },
    'model.v1.todos.id.edit': {
      enabled: true,
      authorization: true,
      serverSideParams: [
        {
          name: 'owner_id_eq',
          type: 'query',
          value: '[[userId]]',
        },
      ],
    },
    'model.v1.todos.id.delete': {
      enabled: true,
      authorization: true,
      serverSideParams: [
        {
          name: 'owner_id_eq',
          type: 'query',
          value: '[[userId]]',
        },
        {
          name: 'status_eq',
          type: 'query',
          value: 'active',
        },
      ],
    },
    'model.v1.todos.status.delete': {
      enabled: true,
      authorization: true,
      serverSideParams: [
        {
          name: 'owner_id_eq',
          type: 'query',
          value: '[[userId]]',
        },
      ],
    },
    'model.v1.todos.unknown.getAll': {
      enabled: true,
      authorization: true,
    },
  },
};

test.describe
  .serial('E2E: DELETE API with SSP ownership scoping on non-unique field', () => {
  let server: E2EServer;
  let user1Token: string;
  let user2Token: string;

  test.beforeAll(async () => {
    server = await createE2EServer(deleteSspE2EConfig);

    user1Token = stubE2ESession(server.app, {
      id: 1,
      email: 'user1@example.com',
    });
    user2Token = stubE2ESession(server.app, {
      id: 2,
      email: 'user2@example.com',
    });
  });

  test.afterAll(async () => {
    if (server) {
      await server.cleanup();
    }
  });

  test.beforeEach(async () => {
    await server.app.db.query('DELETE FROM todos;');
    await server.app.db.query(
      'INSERT INTO todos (id, title, status, owner_id) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
      [1, 'User 1 Todo', 'active', 1, 2, 'User 2 Todo', 'active', 2],
    );
  });

  test('User 1 cannot delete User 2 todo (scoped by [[userId]])', async () => {
    const res = await server.request.delete('/api/v1/todos/status/active', {
      headers: {
        authorization: `Bearer ${user1Token}`,
        'content-type': 'text/plain',
      },
    });

    expect(res.status()).toBe(204);

    // Todo 2 must still exist in the database because owner_id was scoped to 1
    const checkRes = await server.app.db.query<{id: number}>(
      'SELECT id FROM todos WHERE id = ?',
      [2],
    );
    expect(checkRes.rows.length).toBe(1);
    expect(checkRes.rows[0].id).toBe(2);

    // Todo 1 must have been deleted
    const checkTodo1 = await server.app.db.query<{id: number}>(
      'SELECT id FROM todos WHERE id = ?',
      [1],
    );
    expect(checkTodo1.rows.length).toBe(0);
  });

  test('User 2 can delete their own todo', async () => {
    const res = await server.request.delete('/api/v1/todos/status/active', {
      headers: {
        authorization: `Bearer ${user2Token}`,
        'content-type': 'text/plain',
      },
    });

    expect(res.status()).toBe(204);

    // Todo 2 must be deleted from the database
    const checkRes = await server.app.db.query<{id: number}>(
      'SELECT id FROM todos WHERE id = ?',
      [2],
    );
    expect(checkRes.rows.length).toBe(0);
  });

  test('User 1 cannot read, edit, or delete User 2 todo by primaryKey id', async () => {
    // GET /api/v1/todos/id/2 -> data: null
    const getRes = await server.request.get(
      '/api/v1/todos/id/2?owner_id_eq=2',
      {
        headers: {
          authorization: `Bearer ${user1Token}`,
        },
      },
    );
    expect(getRes.status()).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.data.data).toBeNull();

    // PATCH /api/v1/todos/id/2 -> 404 and DB unchanged
    const patchRes = await server.request.patch('/api/v1/todos/id/2', {
      headers: {
        authorization: `Bearer ${user1Token}`,
      },
      data: {title: 'Hijacked'},
    });
    expect(patchRes.status()).toBe(404);

    // DELETE /api/v1/todos/id/2 -> 204 and DB unchanged
    const delRes = await server.request.delete('/api/v1/todos/id/2', {
      headers: {
        authorization: `Bearer ${user1Token}`,
        'content-type': 'text/plain',
      },
    });
    expect(delRes.status()).toBe(204);

    const checkRes = await server.app.db.query<{id: number; title: string}>(
      'SELECT id, title FROM todos WHERE id = ?',
      [2],
    );
    expect(checkRes.rows).toEqual([{id: 2, title: 'User 2 Todo'}]);
  });

  test('User 1 can read, edit, and delete own todo by primaryKey id when SSP conditions match', async () => {
    // GET own todo with matching vs non-matching client query filter
    const nonMatchingGet = await server.request.get(
      '/api/v1/todos/id/1?title_eq=Wrong+Title',
      {
        headers: {
          authorization: `Bearer ${user1Token}`,
        },
      },
    );
    expect(nonMatchingGet.status()).toBe(200);
    expect((await nonMatchingGet.json()).data.data).toBeNull();

    // GET own todo
    const getRes = await server.request.get(
      '/api/v1/todos/id/1?title_eq=User+1+Todo',
      {
        headers: {
          authorization: `Bearer ${user1Token}`,
        },
      },
    );
    expect(getRes.status()).toBe(200);
    expect((await getRes.json()).data.data.id).toBe(1);

    // PATCH own todo with non-matching client query filter -> 404
    const mismatchPatch = await server.request.patch(
      '/api/v1/todos/id/1?title_eq=Wrong+Title',
      {
        headers: {
          authorization: `Bearer ${user1Token}`,
        },
        data: {title: 'Should Not Apply'},
      },
    );
    expect(mismatchPatch.status()).toBe(404);

    // PATCH own todo
    const patchRes = await server.request.patch('/api/v1/todos/id/1', {
      headers: {
        authorization: `Bearer ${user1Token}`,
      },
      data: {title: 'Updated User 1 Todo'},
    });
    expect(patchRes.status()).toBe(200);

    // Archive own todo, then confirm DELETE /id/1 does not delete it because status_eq = active SSP fails
    await server.app.db.query('UPDATE todos SET status = ? WHERE id = ?', [
      'archived',
      1,
    ]);
    const blockedDelRes = await server.request.delete('/api/v1/todos/id/1', {
      headers: {
        authorization: `Bearer ${user1Token}`,
        'content-type': 'text/plain',
      },
    });
    expect(blockedDelRes.status()).toBe(204);
    const stillThere = await server.app.db.query<{id: number}>(
      'SELECT id FROM todos WHERE id = ?',
      [1],
    );
    expect(stillThere.rows.length).toBe(1);

    // Reactivate and delete own todo
    await server.app.db.query('UPDATE todos SET status = ? WHERE id = ?', [
      'active',
      1,
    ]);
    const delRes = await server.request.delete('/api/v1/todos/id/1', {
      headers: {
        authorization: `Bearer ${user1Token}`,
        'content-type': 'text/plain',
      },
    });
    expect(delRes.status()).toBe(204);
    const afterDel = await server.app.db.query<{id: number}>(
      'SELECT id FROM todos WHERE id = ?',
      [1],
    );
    expect(afterDel.rows.length).toBe(0);
  });
});
