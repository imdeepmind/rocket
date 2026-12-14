import {describe, expect, test} from 'vitest';

import {resolveConfig} from '@/lib/config/resolve';
import {
  getGeneratedApiIdentifiers,
  isGeneratedApiIdentifier,
} from '@/lib/config/route-registry';

import {AppConfig, AppConfigInput} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';

const baseInput = (
  overrides: Partial<AppConfigInput> = {},
): AppConfigInput => ({
  application: {name: 'Registry Test'},
  data: {
    models: {
      posts: {
        fields: {
          id: {type: 'integer', primaryKey: true},
          title: {
            type: 'string',
            apis: ['search', 'index', 'edit', 'delete'],
            aggregations: ['count'],
          },
        },
      },
    },
  },
  ...overrides,
});

const resolve = (overrides: Partial<AppConfigInput> = {}) =>
  resolveConfig(baseInput(overrides), {mode: 'dev'});

describe('getGeneratedApiIdentifiers', () => {
  test('includes default and variant identifiers for model operations', () => {
    const ids = getGeneratedApiIdentifiers(
      resolve({
        apiVariants: {
          'model.v1.posts.unknown.getAll': {variants: ['v2', 'mobile']},
        },
      }),
    );

    expect(ids.has('model.v1.posts.unknown.insert')).toBe(true);
    expect(ids.has('model.v1.posts.unknown.getAll')).toBe(true);
    expect(ids.has('model.v2.posts.unknown.getAll')).toBe(true);
    expect(ids.has('model.mobile.posts.unknown.getAll')).toBe(true);
    expect(ids.has('model.v1.posts.id.index')).toBe(true);
    expect(ids.has('model.v1.posts.title.search')).toBe(true);
    expect(ids.has('model.v1.posts.title.edit')).toBe(true);
    expect(ids.has('model.v1.posts.title.delete')).toBe(true);
    expect(ids.has('aggregate.v1.posts.title.getAggregation')).toBe(true);
  });

  test('enumerates injected users model routes when auth is enabled', () => {
    const ids = getGeneratedApiIdentifiers(
      resolve({authentication: betterAuthConfig}),
    );

    expect(ids.has('model.v1.users.unknown.insert')).toBe(true);
    expect(ids.has('model.v1.users.id.index')).toBe(true);
    expect(ids.has('model.v1.users.email.index')).toBe(true);
    expect([...ids].some(id => id.startsWith('auth.'))).toBe(true);
  });

  test('includes custom endpoint identifiers and variants', () => {
    const ids = getGeneratedApiIdentifiers(
      resolve({
        customEndpoints: {
          searchUsers: {
            method: 'GET',
            path: '/search-users',
            description: 'Search',
            handler: {type: 'sql', sql: 'SELECT 1'},
          },
        },
        apiVariants: {
          'custom.v1.all.unknown.searchUsers': {variants: ['admin']},
        },
      }),
    );

    expect(ids.has('custom.v1.all.unknown.searchUsers')).toBe(true);
    expect(ids.has('custom.admin.all.unknown.searchUsers')).toBe(true);
  });

  test('tolerates sparse input shapes', () => {
    const ids = getGeneratedApiIdentifiers({
      application: {name: 'sparse', logLevel: 'info'},
      data: {
        models: {
          users: {
            fields: {id: {type: 'integer', primaryKey: true}},
          },
        },
      },
    } as unknown as AppConfig);

    expect(ids.has('model.v1.users.unknown.insert')).toBe(true);
    expect(ids.has('model.v1.users.id.index')).toBe(true);
  });
});

describe('isGeneratedApiIdentifier', () => {
  test('accepts generated and rejects unknown identifiers', () => {
    const config = resolve();

    expect(
      isGeneratedApiIdentifier(config, 'model.v1.posts.unknown.insert'),
    ).toBe(true);
    expect(isGeneratedApiIdentifier(config, 'model.v1.posts.id.delete')).toBe(
      false,
    );
    expect(
      isGeneratedApiIdentifier(config, 'model.v1.nonexistent.id.index'),
    ).toBe(false);
  });

  test('enumerates enabled auth identifiers and omits disabled auth groups', () => {
    const enabledConfig = resolve({
      authentication: {
        ...betterAuthConfig,
        mfa: {enabled: true},
        apiKey: {enabled: true},
      },
    });
    const enabledIds = getGeneratedApiIdentifiers(enabledConfig);

    expect(enabledIds.has('auth.v1.users.unknown.me')).toBe(true);
    expect(enabledIds.has('auth.v1.users.unknown.login')).toBe(true);
    expect(enabledIds.has('auth.v1.users.unknown.mfaEnable')).toBe(true);
    expect(enabledIds.has('auth.v1.users.unknown.apiKeysCreate')).toBe(true);
    expect(enabledIds.has('auth.v1.users.unknown.ssoSignIn')).toBe(false);

    const disabledAuthConfig = resolve({
      authentication: {enabled: false},
    });
    expect(
      getGeneratedApiIdentifiers(disabledAuthConfig).has(
        'auth.v1.users.unknown.me',
      ),
    ).toBe(false);
  });
});
