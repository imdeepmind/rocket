import {describe, expect, test} from 'vitest';

import {
  getApiRouteTargets,
  resolveApiPolicy,
  resolveAuthRouteTarget,
} from '@/lib/config/api';
import {resolveConfig} from '@/lib/config/resolve';

import {
  ApiVariantEntry,
  AppConfigInput,
  ResolvedAppConfig,
} from '@/interfaces/config';

import {betterAuthConfig} from '@tests/helpers/auth-config';

const baseInput = (
  apis: AppConfigInput['apis'] = {},
  apiVariants: Record<string, ApiVariantEntry> = {},
): AppConfigInput => ({
  application: {name: 'Test App'},
  data: {
    models: {
      users: {
        fields: {
          bio: {type: 'string', apis: ['search'], aggregations: ['count']},
        },
      },
      posts: {
        fields: {
          id: {type: 'integer', primaryKey: true},
          title: {type: 'string', apis: ['search']},
        },
      },
    },
  },
  authentication: betterAuthConfig,
  apis,
  apiVariants,
});

const resolve = (
  apis: AppConfigInput['apis'] = {},
  apiVariants: Record<string, ApiVariantEntry> = {},
): ResolvedAppConfig =>
  resolveConfig(baseInput(apis, apiVariants), {mode: 'dev'});

const rbacBaseInput = (
  apis: AppConfigInput['apis'] = {},
  apiVariants: Record<string, ApiVariantEntry> = {},
): AppConfigInput => ({
  ...baseInput(apis, apiVariants),
  rbac: {
    enabled: true,
    roleField: 'role',
    defaultRole: 'viewer',
    roles: {
      admin: {includes: ['*']},
      lead_editor: {includes: ['editor:*']},
      'editor:senior': {includes: ['editor:junior', 'viewer']},
      'editor:junior': {includes: ['viewer']},
      viewer: {},
    },
  },
});

const resolveWithRbac = (
  apis: AppConfigInput['apis'] = {},
  apiVariants: Record<string, ApiVariantEntry> = {},
): ResolvedAppConfig =>
  resolveConfig(rbacBaseInput(apis, apiVariants), {mode: 'dev'});

describe('resolveApiPolicy', () => {
  test('derives defaults for a plain model API', () => {
    const policy = resolveApiPolicy(resolve(), 'model.v1.posts.title.search');

    expect(policy).toEqual({
      enabled: true,
      tags: ['Posts', 'Read'],
      authorization: true,
      bypassSecret: false,
      webhooks: [],
      serverSideParams: [],
      supportedQueries: undefined,
      supportedAggregations: undefined,
    });
  });

  test('authorization falls back to the global authentication flag', () => {
    const config = resolveConfig(
      {...baseInput(), authentication: {enabled: false}},
      {mode: 'dev'},
    );

    expect(
      resolveApiPolicy(config, 'model.v1.posts.title.search').authorization,
    ).toBe(false);
  });

  test('explicit override values win over derived defaults', () => {
    const config = resolve({
      'model.v1.posts.title.search': {
        enabled: true,
        tags: ['Custom'],
        authorization: false,
        bypassSecret: true,
        webhooks: [
          {
            url: 'https://example.com',
            data: ['query'],
            triggerOnRequest: true,
            triggerOnResponse: false,
          },
        ],
        serverSideParams: [{type: 'query', name: 'org', value: 'acme'}],
        supportedQueries: ['eq'],
        supportedAggregations: ['count'],
      },
    });

    const policy = resolveApiPolicy(config, 'model.v1.posts.title.search');

    expect(policy.tags).toEqual(['Custom']);
    expect(policy.authorization).toBe(false);
    expect(policy.bypassSecret).toBe(true);
    expect(policy.webhooks).toHaveLength(1);
    expect(policy.serverSideParams).toHaveLength(1);
    expect(policy.supportedQueries).toEqual(['eq']);
    expect(policy.supportedAggregations).toEqual(['count']);
  });

  test('explicit enabled:false disables the API', () => {
    const config = resolve({'model.v1.posts.title.search': {enabled: false}});

    expect(
      resolveApiPolicy(config, 'model.v1.posts.title.search').enabled,
    ).toBe(false);
  });

  test('CRUD APIs of the auth user model are disabled by default', () => {
    const config = resolve();

    expect(
      resolveApiPolicy(config, 'model.v1.users.email.search').enabled,
    ).toBe(false);
  });

  test('explicit enabled:true re-enables auth-model CRUD APIs', () => {
    const config = resolve({'model.v1.users.email.search': {enabled: true}});

    expect(
      resolveApiPolicy(config, 'model.v1.users.email.search').enabled,
    ).toBe(true);
  });

  test('non-model modules stay enabled for the auth user model while aggregate follows disableModelAPIs', () => {
    const config = resolve();

    expect(
      resolveApiPolicy(config, 'auth.v1.users.unknown.login').enabled,
    ).toBe(true);
    expect(
      resolveApiPolicy(config, 'aggregate.v1.users.email.getAggregation')
        .enabled,
    ).toBe(false);
  });

  test('variant inherits scalar fields from the base override', () => {
    const config = resolve({
      'model.v1.posts.title.search': {
        tags: ['Base Tag'],
        authorization: false,
        bypassSecret: true,
        enabled: true,
      },
    });

    const policy = resolveApiPolicy(config, 'model.admin.posts.title.search');

    expect(policy.enabled).toBe(true);
    expect(policy.tags).toEqual(['Base Tag']);
    expect(policy.authorization).toBe(false);
    expect(policy.bypassSecret).toBe(true);
  });

  test('variant explicit scalar values override the base', () => {
    const config = resolve({
      'model.v1.posts.title.search': {tags: ['Base Tag'], enabled: true},
      'model.admin.posts.title.search': {tags: ['Admin Tag'], enabled: false},
    });

    const policy = resolveApiPolicy(config, 'model.admin.posts.title.search');

    expect(policy.tags).toEqual(['Admin Tag']);
    expect(policy.enabled).toBe(false);
  });

  test('list fields never inherit from the base override', () => {
    const config = resolve({
      'model.v1.posts.title.search': {
        webhooks: [
          {
            url: 'https://example.com',
            data: ['query'],
            triggerOnRequest: true,
            triggerOnResponse: false,
          },
        ],
        serverSideParams: [{type: 'query', name: 'org', value: 'acme'}],
        supportedQueries: ['eq'],
        supportedAggregations: ['count'],
        enabled: true,
      },
    });

    const policy = resolveApiPolicy(config, 'model.admin.posts.title.search');

    expect(policy.webhooks).toEqual([]);
    expect(policy.serverSideParams).toEqual([]);
    expect(policy.supportedQueries).toBeUndefined();
    expect(policy.supportedAggregations).toBeUndefined();
  });

  test('derives auth tags per operation', () => {
    const config = resolve();

    expect(
      resolveApiPolicy(config, 'auth.v1.users.unknown.login').tags,
    ).toEqual(['Users', 'Auth', 'Login']);
    expect(
      resolveApiPolicy(config, 'auth.v1.users.unknown.otpVerifyLogin').tags,
    ).toEqual(['Users', 'Auth', 'OTP']);
    expect(resolveApiPolicy(config, 'auth.v1.users.unknown.me').tags).toEqual([
      'Users',
      'Auth',
      'Profile',
    ]);
  });

  test('malformed identifiers fall back to global defaults', () => {
    const policy = resolveApiPolicy(resolve(), 'not-an-identifier');

    expect(policy.enabled).toBe(true);
    expect(policy.tags).toEqual([]);
  });

  test('roles stays undefined when no roles are specified on the API', () => {
    const config = resolveWithRbac();
    const policy = resolveApiPolicy(config, 'model.v1.posts.title.search');
    expect(policy.roles).toBeUndefined();
  });

  test('roles expands concrete roles and namespaced wildcards when RBAC is enabled', () => {
    const config = resolveWithRbac({
      'model.v1.posts.title.search': {
        roles: ['editor:*', 'viewer'],
      },
    });
    const policy = resolveApiPolicy(config, 'model.v1.posts.title.search');
    expect(policy.roles).toEqual(
      new Set(['editor:senior', 'editor:junior', 'viewer']),
    );
  });

  test('roles expands universal wildcard "*" to all declared roles', () => {
    const config = resolveWithRbac({
      'model.v1.posts.title.search': {
        roles: ['*'],
      },
    });
    const policy = resolveApiPolicy(config, 'model.v1.posts.title.search');
    expect(policy.roles).toEqual(
      new Set([
        'admin',
        'lead_editor',
        'editor:senior',
        'editor:junior',
        'viewer',
      ]),
    );
  });

  test('variant inherits roles from base override when not explicitly set', () => {
    const config = resolveWithRbac(
      {
        'model.v1.posts.title.search': {
          roles: ['editor:*'],
        },
      },
      {'model.v1.posts.title.search': {variants: ['custom']}},
    );
    const policy = resolveApiPolicy(config, 'model.custom.posts.title.search');
    expect(policy.roles).toEqual(new Set(['editor:senior', 'editor:junior']));
  });

  test('variant explicit roles override base roles', () => {
    const config = resolveWithRbac(
      {
        'model.v1.posts.title.search': {
          roles: ['editor:*'],
        },
        'model.custom.posts.title.search': {
          roles: ['admin'],
        },
      },
      {'model.v1.posts.title.search': {variants: ['custom']}},
    );
    const policy = resolveApiPolicy(config, 'model.custom.posts.title.search');
    expect(policy.roles).toEqual(new Set(['admin']));
  });

  test('roles stays undefined when RBAC is disabled even if apis has roles', () => {
    const config = resolve({
      'model.v1.posts.title.search': {
        roles: ['admin'],
      },
    });
    const policy = resolveApiPolicy(config, 'model.v1.posts.title.search');
    expect(policy.roles).toBeUndefined();
  });

  test('resolves wildcard and concrete role policies across a full role hierarchy', () => {
    const config = resolveConfig(
      {
        ...baseInput({
          'aggregate.admin.users.id.getAggregation': {roles: ['admin']},
          'model.test.posts.unknown.insert': {roles: ['editor:*']},
          'model.test.users.id.index': {roles: ['*']},
          'model.test.users.unknown.getAll': {authorization: true},
          'custom.test.all.unknown.updatePostTitle': {
            roles: ['editor:senior', 'admin'],
          },
        }),
        application: {
          name: 'Test App',
          dangerouslyOverrideDefaultVariant: 'test',
        },
        rbac: {
          enabled: true,
          roleField: 'role',
          defaultRole: 'viewer',
          roles: {
            admin: {includes: ['*']},
            lead_editor: {includes: ['editor:*']},
            'editor:senior': {includes: ['editor:junior', 'viewer']},
            'editor:junior': {includes: ['viewer']},
            auditor: {includes: ['viewer']},
            viewer: {},
          },
        },
      },
      {mode: 'dev'},
    );

    // 1. Exact role
    const adminPolicy = resolveApiPolicy(
      config,
      'aggregate.admin.users.id.getAggregation',
    );
    expect(adminPolicy.roles).toEqual(new Set(['admin']));

    // 2. Namespaced wildcard "editor:*" -> expands to editor:senior, editor:junior
    const insertPolicy = resolveApiPolicy(
      config,
      'model.test.posts.unknown.insert',
    );
    expect(insertPolicy.roles).toEqual(
      new Set(['editor:senior', 'editor:junior']),
    );

    // 3. Universal wildcard "*" -> expands to all declared roles
    const indexPolicy = resolveApiPolicy(config, 'model.test.users.id.index');
    expect(indexPolicy.roles).toEqual(
      new Set([
        'admin',
        'lead_editor',
        'editor:senior',
        'editor:junior',
        'auditor',
        'viewer',
      ]),
    );

    // 4. Multiple concrete roles
    const customPolicy = resolveApiPolicy(
      config,
      'custom.test.all.unknown.updatePostTitle',
    );
    expect(customPolicy.roles).toEqual(new Set(['editor:senior', 'admin']));

    // 5. Authorized endpoint with no roles specified -> undefined
    const getAllPolicy = resolveApiPolicy(
      config,
      'model.test.users.unknown.getAll',
    );
    expect(getAllPolicy.authorization).toBe(true);
    expect(getAllPolicy.roles).toBeUndefined();

    // 6. Public endpoint with no authorization -> undefined
    const publicPolicy = resolveApiPolicy(
      config,
      'aggregate.test.users.email.getAggregation',
    );
    expect(publicPolicy.roles).toBeUndefined();
  });
});

describe('getApiRouteTargets', () => {
  test('returns only the default variant when no variants are configured', () => {
    const targets = getApiRouteTargets(
      resolve(),
      'model',
      'posts',
      'title',
      'search',
    );

    expect(targets.map(t => t.variant)).toEqual(['v1']);
    expect(targets[0].identifier).toBe('model.v1.posts.title.search');
  });

  test('returns default + configured variants in order', () => {
    const config = resolve(
      {},
      {
        'model.v1.posts.title.search': {variants: ['admin', 'beta']},
      },
    );

    const targets = getApiRouteTargets(
      config,
      'model',
      'posts',
      'title',
      'search',
    );

    expect(targets.map(t => t.variant)).toEqual(['v1', 'admin', 'beta']);
  });

  test('deduplicates a configured variant equal to the default', () => {
    const config = resolve(
      {},
      {
        'model.v1.posts.title.search': {variants: ['v1', 'admin']},
      },
    );

    const targets = getApiRouteTargets(
      config,
      'model',
      'posts',
      'title',
      'search',
    );

    expect(targets.map(t => t.variant)).toEqual(['v1', 'admin']);
  });

  test('omits disabled variants', () => {
    const config = resolve(
      {'model.admin.posts.title.search': {enabled: false}},
      {'model.v1.posts.title.search': {variants: ['admin']}},
    );

    const targets = getApiRouteTargets(
      config,
      'model',
      'posts',
      'title',
      'search',
    );

    expect(targets.map(t => t.variant)).toEqual(['v1']);
  });

  test('auth-model variants obey the auth-model enablement rule', () => {
    // Regression: variants used to bypass the "auth model CRUD is off" rule.
    const config = resolve(
      {},
      {
        'model.v1.users.email.search': {variants: ['admin']},
      },
    );

    expect(
      getApiRouteTargets(config, 'model', 'users', 'email', 'search'),
    ).toEqual([]);
  });

  test('auth-model variants are registered when explicitly enabled', () => {
    const config = resolve(
      {
        'model.v1.users.email.search': {enabled: true},
        'model.admin.users.email.search': {enabled: true},
      },
      {'model.v1.users.email.search': {variants: ['admin']}},
    );

    const targets = getApiRouteTargets(
      config,
      'model',
      'users',
      'email',
      'search',
    );

    expect(targets.map(t => t.variant)).toEqual(['v1', 'admin']);
  });

  test('each target carries its resolved policy', () => {
    const config = resolve(
      {'model.admin.posts.title.search': {tags: ['Admin']}},
      {'model.v1.posts.title.search': {variants: ['admin']}},
    );

    const targets = getApiRouteTargets(
      config,
      'model',
      'posts',
      'title',
      'search',
    );

    expect(targets[0].policy.tags).toEqual(['Posts', 'Read']);
    expect(targets[1].policy.tags).toEqual(['Admin']);
  });
});

test('resolveApiPolicy handles internal auth models as hard-blocked', () => {
  const config = resolve();

  expect(
    resolveApiPolicy(config, 'model.v1.sessions.unknown.getAll').enabled,
  ).toBe(false);
  expect(
    resolveApiPolicy(config, 'model.v1.accounts.unknown.getAll').enabled,
  ).toBe(false);
  expect(
    resolveApiPolicy(config, 'model.v1.verifications.unknown.getAll').enabled,
  ).toBe(false);
});

test('resolveAuthRouteTarget defaults public auth routes to authorization=false and protected routes to true', () => {
  const config = resolve({
    'auth.v1.users.unknown.register': {enabled: false},
    'auth.v1.users.unknown.me': {tags: ['CustomAuth']},
  });

  const loginTarget = resolveAuthRouteTarget(config, 'login');
  expect(loginTarget.identifier).toBe('auth.v1.users.unknown.login');
  expect(loginTarget.policy.enabled).toBe(true);
  expect(loginTarget.policy.authorization).toBe(false);

  const registerTarget = resolveAuthRouteTarget(config, 'register');
  expect(registerTarget.identifier).toBe('auth.v1.users.unknown.register');
  expect(registerTarget.policy.enabled).toBe(false);

  const meTarget = resolveAuthRouteTarget(config, 'me');
  expect(meTarget.identifier).toBe('auth.v1.users.unknown.me');
  expect(meTarget.policy.authorization).toBe(true);
  expect(meTarget.policy.tags).toEqual(['CustomAuth']);
});
