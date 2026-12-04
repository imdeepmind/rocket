import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {PassThrough} from 'stream';

import {describe, expect, it, vi} from 'vitest';

import {
  autoResolveMissingHints,
  extractMysqlDatabaseName,
  formatMissingHintsGuidance,
  introspectRenameCandidates,
  isMissingHintsError,
  parseHintsOption,
  promptForMissingHints,
} from '@/migrator/hints';

import {resolveModel} from '@/lib/config/resolve';

describe('migrator hints helpers', () => {
  it('parseHintsOption returns [] for empty input', () => {
    expect(parseHintsOption(undefined)).toEqual([]);
    expect(parseHintsOption('')).toEqual([]);
    expect(parseHintsOption('   ')).toEqual([]);
  });

  it('parseHintsOption parses inline JSON array', () => {
    const raw = JSON.stringify([
      {type: 'create', kind: 'table', entity: ['public', 'notes']},
    ]);
    expect(parseHintsOption(raw)).toEqual([
      {type: 'create', kind: 'table', entity: ['public', 'notes']},
    ]);
  });

  it('parseHintsOption reads hints from a JSON file path', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ross-hints-'));
    try {
      const filePath = path.join(tmpDir, 'hints.json');
      const data = [
        {
          type: 'rename',
          kind: 'table',
          from: ['public', 'posts'],
          to: ['public', 'notes'],
        },
      ];
      fs.writeFileSync(filePath, JSON.stringify(data), 'utf-8');
      expect(parseHintsOption(filePath)).toEqual(data);
    } finally {
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });

  it('parseHintsOption throws on invalid JSON or non-array input', () => {
    expect(() => parseHintsOption('[invalid')).toThrow(/Invalid hints JSON/);
    expect(() => parseHintsOption('{"type":"create"}')).toThrow(
      /ENOENT|no such file/,
    );
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ross-hints-bad-'));
    try {
      const filePath = path.join(tmpDir, 'bad.json');
      fs.writeFileSync(filePath, '{"not":"an array"}', 'utf-8');
      expect(() => parseHintsOption(filePath)).toThrow(/expected a JSON array/);
    } finally {
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });

  it('isMissingHintsError identifies Drizzle MissingHintsError objects', () => {
    expect(
      isMissingHintsError({
        code: 'missing_hints',
        missingHints: [
          {
            type: 'rename_or_create',
            kind: 'table',
            entity: ['public', 'notes'],
          },
        ],
      }),
    ).toBe(true);
    expect(isMissingHintsError(new Error('other'))).toBe(false);
    expect(isMissingHintsError(null)).toBe(false);
  });

  it('autoResolveMissingHints maps rename_or_create to create and confirms data loss', () => {
    expect(
      autoResolveMissingHints([
        {type: 'rename_or_create', kind: 'table', entity: ['public', 'notes']},
        {
          type: 'confirm_data_loss',
          kind: 'table',
          entity: ['public', 'posts'],
          reason: 'non_empty',
        },
      ]),
    ).toEqual([
      {type: 'create', kind: 'table', entity: ['public', 'notes']},
      {type: 'confirm_data_loss', kind: 'table', entity: ['public', 'posts']},
    ]);
  });

  it('introspectRenameCandidates returns deleted tables for sqlite', async () => {
    const query = async () => [{name: 'posts'}, {name: '__drizzle_migrations'}];
    const models = {
      notes: resolveModel({
        timestamps: false,
        fields: {
          id: {type: 'integer', primaryKey: true},
        },
      }),
    };
    const candidates = await introspectRenameCandidates(
      query,
      'sqlite',
      './test.db',
      models,
      [{type: 'rename_or_create', kind: 'table', entity: ['public', 'notes']}],
    );
    expect(candidates.get('rename_or_create:table:public.notes')).toEqual([
      ['public', 'posts'],
    ]);
  });

  it('promptForMissingHints resolves create, rename, and confirm_data_loss interactively', async () => {
    const candidates = new Map<string, string[][]>([
      ['rename_or_create:table:public.notes', [['public', 'posts']]],
    ]);

    const inputRename = new PassThrough();
    const outputRename = new PassThrough();
    inputRename.write('2\n');
    setTimeout(() => {
      inputRename.write('y\n');
    }, 10);

    const resolved = await promptForMissingHints(
      [
        {type: 'rename_or_create', kind: 'table', entity: ['public', 'notes']},
        {
          type: 'confirm_data_loss',
          kind: 'column',
          entity: ['public', 'notes', 'old_col'],
          reason: 'non_empty',
        },
      ],
      candidates,
      {input: inputRename, output: outputRename},
    );

    expect(resolved).toEqual([
      {
        type: 'rename',
        kind: 'table',
        from: ['public', 'posts'],
        to: ['public', 'notes'],
      },
      {
        type: 'confirm_data_loss',
        kind: 'column',
        entity: ['public', 'notes', 'old_col'],
      },
    ]);

    const inputAbort = new PassThrough();
    const outputAbort = new PassThrough();
    inputAbort.end('n\n');
    await expect(
      promptForMissingHints(
        [
          {
            type: 'confirm_data_loss',
            kind: 'table',
            entity: ['public', 'posts'],
          },
        ],
        new Map(),
        {input: inputAbort, output: outputAbort},
      ),
    ).rejects.toThrow(/Migration aborted by user/);
  });

  it('formatMissingHintsGuidance includes unresolved hints and flags', () => {
    const msg = formatMissingHintsGuidance([
      {type: 'rename_or_create', kind: 'table', entity: ['public', 'notes']},
    ]);
    expect(msg).toContain('--hints');
    expect(msg).toContain('--force');
    expect(msg).toContain('notes');
  });

  it('extractMysqlDatabaseName handles invalid URLs and parseHintsOption handles edge cases', () => {
    expect(extractMysqlDatabaseName('not a url')).toBe('');
    expect(parseHintsOption(undefined)).toEqual([]);
    expect(parseHintsOption('   ')).toEqual([]);
    expect(() => parseHintsOption('not-json')).toThrow();
    expect(() => parseHintsOption('[1]')).toThrow(/JSON array/);
  });

  it('introspectRenameCandidates queries postgres, mysql, and sqlite including timestamps', async () => {
    const pgQuery = vi
      .fn()
      .mockResolvedValueOnce([{name: 'old_tbl'}, {name: 'notes'}])
      .mockResolvedValueOnce([
        {name: 'id'},
        {name: 'old_col'},
        {name: 'created_at'},
      ]);
    const models = {
      notes: {
        timestamps: true,
        fields: {id: {type: 'integer', primaryKey: true}},
      },
    } as never;
    const missing = [
      {type: 'rename_or_create', kind: 'table', entity: ['public', 'posts']},
      {
        type: 'rename_or_create',
        kind: 'column',
        entity: ['public', 'notes', 'body'],
      },
    ] as never;

    const pgCandidates = await introspectRenameCandidates(
      pgQuery,
      'postgres',
      'postgres://u:p@localhost:5432/app',
      models,
      missing,
    );
    expect(pgCandidates.get('rename_or_create:table:public.posts')).toEqual([
      ['public', 'old_tbl'],
    ]);
    expect(
      pgCandidates.get('rename_or_create:column:public.notes.body'),
    ).toEqual([['public', 'notes', 'old_col']]);

    const mysqlQuery = vi
      .fn()
      .mockResolvedValueOnce([{TABLE_NAME: 'legacy_tbl'}])
      .mockResolvedValueOnce([{COLUMN_NAME: 'legacy_col'}]);
    const mysqlCandidates = await introspectRenameCandidates(
      mysqlQuery,
      'mysql',
      'mysql://u:p@localhost:3306/appdb',
      models,
      missing,
    );
    expect(mysqlCandidates.get('rename_or_create:table:public.posts')).toEqual([
      ['public', 'legacy_tbl'],
    ]);
    expect(
      mysqlCandidates.get('rename_or_create:column:public.notes.body'),
    ).toEqual([['public', 'notes', 'legacy_col']]);

    const sqliteQuery = vi
      .fn()
      .mockResolvedValueOnce([{name: 'sqlite_old_tbl'}])
      .mockResolvedValueOnce([{name: 'sqlite_old_col'}]);
    const sqliteCandidates = await introspectRenameCandidates(
      sqliteQuery,
      'sqlite',
      'file:./test.db',
      models,
      missing,
    );
    expect(sqliteCandidates.get('rename_or_create:table:public.posts')).toEqual(
      [['public', 'sqlite_old_tbl']],
    );
    expect(
      sqliteCandidates.get('rename_or_create:column:public.notes.body'),
    ).toEqual([['public', 'notes', 'sqlite_old_col']]);

    // Column hint with missing tableName is skipped, and missing model falls back to empty fields
    const edgeCandidates = await introspectRenameCandidates(
      vi.fn().mockResolvedValue([{name: 'col1'}]),
      'postgres',
      'postgres://u:p@localhost:5432/app',
      {},
      [
        {type: 'rename_or_create', kind: 'column', entity: ['public']},
        {
          type: 'rename_or_create',
          kind: 'column',
          entity: ['public', 'unconfigured_tbl', 'col2'],
        },
      ] as never,
    );
    expect(edgeCandidates.has('rename_or_create:column:public')).toBe(false);
    expect(
      edgeCandidates.get(
        'rename_or_create:column:public.unconfigured_tbl.col2',
      ),
    ).toEqual([['public', 'unconfigured_tbl', 'col1']]);
  });

  it('promptForMissingHints handles empty default, invalid retry, and confirm_data_loss y', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    setTimeout(() => {
      input.write('99\n');
    }, 5);
    setTimeout(() => {
      input.write('\n');
    }, 10);
    setTimeout(() => {
      input.write('y\n');
    }, 15);

    const resolved = await promptForMissingHints(
      [
        {type: 'rename_or_create', kind: 'table', entity: ['public', 'posts']},
        {
          type: 'confirm_data_loss',
          kind: 'column',
          entity: ['public', 'posts', 'legacy'],
          reason: 'column drop',
        },
      ],
      new Map(),
      {input, output},
    );

    expect(resolved).toEqual([
      {type: 'create', kind: 'table', entity: ['public', 'posts']},
      {
        type: 'confirm_data_loss',
        kind: 'column',
        entity: ['public', 'posts', 'legacy'],
      },
    ]);

    const emptyEntityIn = new PassThrough();
    const emptyEntityOut = new PassThrough();
    setTimeout(() => {
      emptyEntityIn.write('2\n');
    }, 5);
    const renameFromEmpty = await promptForMissingHints(
      [{type: 'rename_or_create', kind: 'table', entity: []}],
      new Map([['rename_or_create:table:', [[]]]]),
      {input: emptyEntityIn, output: emptyEntityOut},
    );
    expect(renameFromEmpty).toEqual([
      {type: 'rename', kind: 'table', from: [], to: []},
    ]);
  });
});
