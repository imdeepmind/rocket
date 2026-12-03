import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {PassThrough} from 'stream';

import {describe, expect, it} from 'vitest';

import {
  autoResolveMissingHints,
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
});
