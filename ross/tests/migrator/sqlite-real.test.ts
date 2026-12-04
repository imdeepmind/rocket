import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import Database from 'better-sqlite3';
import {describe, expect, it, vi} from 'vitest';

vi.unmock('better-sqlite3');

describe('migrateDatabase (real sqlite)', () => {
  it('pushes schema into a real sqlite file without creating .migrations temp files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ross-migrate-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const cwdBefore = process.cwd();
    process.chdir(tmpDir);

    try {
      const {default: migrateDatabase} = await import('@/migrator/index');
      const {resolveModel} = await import('@/lib/config/resolve');

      await migrateDatabase({
        application: {name: 'test-app', logLevel: 'silent'},
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbPath},
          },
          cache: {engine: 'memory'},
        },
        data: {
          models: {
            users: resolveModel({
              timestamps: true,
              fields: {
                id: {type: 'integer', primaryKey: true, autoIncrement: true},
                email: {type: 'string', nullable: false, unique: true},
              },
              indexes: {
                idx_users_email: {fields: ['email'], unique: true},
              },
            }),
          },
        },
        routes: {},
      } as unknown as Parameters<typeof migrateDatabase>[0]);

      const db = new Database(dbPath);
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='users'",
        )
        .all();
      const columns = db.prepare('PRAGMA table_info("users")').all() as Array<{
        name: string;
      }>;
      db.close();

      expect(tables).toHaveLength(1);
      expect(columns.map(c => c.name)).toEqual(
        expect.arrayContaining(['id', 'email', 'created_at', 'updated_at']),
      );
      expect(fs.existsSync(path.join(tmpDir, '.migrations'))).toBe(false);
    } finally {
      process.chdir(cwdBefore);
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });

  it('handles rename_or_create and confirm_data_loss via --hints and --force', async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ross-migrate-hints-'),
    );
    const dbPath = path.join(tmpDir, 'test.db');

    const seedDb = new Database(dbPath);
    seedDb.exec('CREATE TABLE posts (id INTEGER PRIMARY KEY, title TEXT);');
    seedDb.exec("INSERT INTO posts (id, title) VALUES (1, 'hello');");
    seedDb.close();

    try {
      const {default: migrateDatabase} = await import('@/migrator/index');
      const {resolveModel} = await import('@/lib/config/resolve');

      const config = {
        application: {name: 'test-app', logLevel: 'silent'},
        infrastructure: {
          database: {
            engine: 'sqlite',
            connection: {url: dbPath},
          },
          cache: {engine: 'memory'},
        },
        data: {
          models: {
            notes: resolveModel({
              timestamps: false,
              fields: {
                id: {type: 'integer', primaryKey: true, autoIncrement: true},
                title: {type: 'string', nullable: true},
              },
            }),
          },
        },
        routes: {},
      } as unknown as Parameters<typeof migrateDatabase>[0];

      // 1. Non-interactive without hints or force fails with actionable guidance
      await expect(
        migrateDatabase(config, {interactive: false}),
      ).rejects.toThrow(/--hints|--force/);

      // 2. Explicit rename hint preserves data in renamed table
      await migrateDatabase(config, {
        interactive: false,
        hints: [
          {
            type: 'rename',
            kind: 'table',
            from: ['public', 'posts'],
            to: ['public', 'notes'],
          },
        ],
      });

      const afterRename = new Database(dbPath);
      const rows = afterRename.prepare('SELECT id, title FROM notes').all();
      afterRename.close();
      expect(rows).toEqual([{id: 1, title: 'hello'}]);

      // 3. Force mode auto-resolves new table + non-empty dropped table
      const config2 = {
        ...config,
        data: {
          models: {
            articles: resolveModel({
              timestamps: false,
              fields: {
                id: {type: 'integer', primaryKey: true, autoIncrement: true},
              },
            }),
          },
        },
      } as unknown as Parameters<typeof migrateDatabase>[0];

      await migrateDatabase(config2, {interactive: false, force: true});

      const afterForce = new Database(dbPath);
      const tables = afterForce
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='articles'",
        )
        .all();
      afterForce.close();
      expect(tables).toHaveLength(1);
    } finally {
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });
});
