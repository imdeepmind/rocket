import {getTableConfig as getMysqlTableConfig} from 'drizzle-orm/mysql-core';
import {getTableConfig as getPgTableConfig} from 'drizzle-orm/pg-core';
import {getTableConfig as getSqliteTableConfig} from 'drizzle-orm/sqlite-core';
import {describe, expect, it} from 'vitest';

import {resolveModel} from '@/lib/config/resolve';
import {buildDrizzleSchema} from '@/lib/database/schema';

describe('buildDrizzleSchema', () => {
  const buildModels = () => ({
    users: resolveModel({
      timestamps: true,
      fields: {
        id: {type: 'integer', primaryKey: true, autoIncrement: true},
        email: {type: 'string', nullable: false, unique: true},
        bio: {type: 'text'},
        active: {type: 'boolean', default: true},
        score: {type: 'decimal', default: {raw: '0'}},
        birth_date: {type: 'date'},
        last_login: {type: 'datetime'},
        meta: {type: 'json'},
        role: {type: 'enum', values: ['admin', 'user']},
        external_id: {type: 'uuid'},
        tracking_id: {type: 'ulid'},
        parent_id: {type: 'integer'},
      },
      indexes: {
        idx_email: {fields: ['email'], unique: true},
        idx_role_active: {fields: ['role', 'active'], unique: false},
      },
      relations: {
        fk_user_parent: {
          type: 'belongsTo',
          model: 'users',
          localField: 'parent_id',
          foreignField: 'id',
          onDelete: 'set null',
          onUpdate: 'cascade',
        },
      },
    }),
    posts: resolveModel({
      timestamps: false,
      fields: {
        id: {type: 'uuid', primaryKey: true},
        user_id: {type: 'integer', nullable: false},
        title: {type: 'string', nullable: false},
      },
      relations: {
        fk_posts_user: {
          type: 'belongsTo',
          model: 'users',
          localField: 'user_id',
          foreignField: 'id',
          onDelete: 'cascade',
        },
      },
    }),
  });

  it('builds sqlite tables with columns, timestamps, indexes, and foreign keys', () => {
    const models = buildModels();
    const {tables, enums, imports} = buildDrizzleSchema(models, 'sqlite');

    expect(Object.keys(enums)).toEqual([]);
    expect(Object.keys(tables).sort()).toEqual(['posts', 'users']);
    expect(imports.users).toBe(tables.users);
    expect(imports.posts).toBe(tables.posts);

    const usersCfg = getSqliteTableConfig(
      tables.users as Parameters<typeof getSqliteTableConfig>[0],
    );
    expect(usersCfg.name).toBe('users');
    const colNames = usersCfg.columns.map(c => c.name);
    expect(colNames).toContain('created_at');
    expect(colNames).toContain('updated_at');
    expect(usersCfg.indexes.map(i => i.config.name).sort()).toEqual([
      'idx_email',
      'idx_role_active',
    ]);
    expect(usersCfg.foreignKeys).toHaveLength(1);

    const postsCfg = getSqliteTableConfig(
      tables.posts as Parameters<typeof getSqliteTableConfig>[0],
    );
    expect(postsCfg.columns.map(c => c.name)).not.toContain('created_at');
    expect(postsCfg.foreignKeys).toHaveLength(1);
  });

  it('builds mysql tables with columns, autoincrement, enums, indexes, and foreign keys', () => {
    const models = buildModels();
    const {tables, enums} = buildDrizzleSchema(models, 'mysql');

    expect(Object.keys(enums)).toEqual([]);
    const usersCfg = getMysqlTableConfig(
      tables.users as Parameters<typeof getMysqlTableConfig>[0],
    );
    expect(usersCfg.name).toBe('users');
    expect(usersCfg.columns.map(c => c.name)).toContain('created_at');
    expect(usersCfg.indexes.map(i => i.config.name).sort()).toEqual([
      'idx_email',
      'idx_role_active',
    ]);
    expect(usersCfg.foreignKeys).toHaveLength(1);
  });

  it('builds postgres tables and registers pgEnum exports in imports', () => {
    const models = buildModels();
    const {tables, enums, imports} = buildDrizzleSchema(models, 'postgres');

    expect(Object.keys(enums)).toEqual(['users_role_enum']);
    expect(imports.users_role_enum).toBe(enums.users_role_enum);

    const usersCfg = getPgTableConfig(
      tables.users as Parameters<typeof getPgTableConfig>[0],
    );
    expect(usersCfg.name).toBe('users');
    expect(usersCfg.columns.map(c => c.name)).toContain('created_at');
    expect(usersCfg.indexes.map(i => i.config.name).sort()).toEqual([
      'idx_email',
      'idx_role_active',
    ]);
    expect(usersCfg.foreignKeys).toHaveLength(1);
  });

  it('handles out-of-order model dependencies and does not overwrite explicit timestamps', () => {
    const models = {
      child: resolveModel({
        timestamps: true,
        fields: {
          id: {type: 'integer', primaryKey: true},
          parent_id: {type: 'integer'},
          created_at: {type: 'string', nullable: false},
          updated_at: {type: 'string', nullable: false},
        },
        relations: {
          fk_child_parent: {
            type: 'belongsTo',
            model: 'parent',
            localField: 'parent_id',
            foreignField: 'id',
          },
        },
      }),
      parent: resolveModel({
        timestamps: false,
        fields: {
          id: {type: 'integer', primaryKey: true},
        },
      }),
    };

    const {tables} = buildDrizzleSchema(models, 'postgres');
    const childCfg = getPgTableConfig(
      tables.child as Parameters<typeof getPgTableConfig>[0],
    );
    const createdAtCol = childCfg.columns.find(c => c.name === 'created_at');
    expect(createdAtCol?.dataType).toBe('string');
  });

  it('covers non-autoincrement primary keys, self-references, and sparse models across engines', () => {
    const models = {
      self_ref: resolveModel({
        timestamps: false,
        fields: {
          id: {type: 'integer', primaryKey: true, autoIncrement: false},
          parent_id: {type: 'integer'},
          status: {type: 'enum', values: ['open', 'closed']},
        },
        relations: {
          fk_self: {
            type: 'belongsTo',
            model: 'self_ref',
            localField: 'parent_id',
            foreignField: 'id',
            onDelete: 'cascade',
            onUpdate: 'restrict',
          },
        },
      }),
      plain: resolveModel({
        timestamps: false,
        fields: {
          id: {type: 'string', primaryKey: true},
        },
      }),
    };

    for (const engine of ['sqlite', 'mysql', 'postgres'] as const) {
      const {tables} = buildDrizzleSchema(models, engine);
      expect(tables.self_ref).toBeDefined();
      expect(tables.plain).toBeDefined();
    }
  });
});
