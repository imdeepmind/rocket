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
});
