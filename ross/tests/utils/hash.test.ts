import {describe, expect, test} from 'vitest';

import {sha256} from '@/utils/hash';

describe('Hash Utilities', () => {
  test('sha256 returns a deterministic 64-char hex digest', () => {
    const a = sha256('token-value');
    const b = sha256('token-value');
    const c = sha256('other-value');

    expect(a).toHaveLength(64);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
