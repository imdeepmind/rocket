import * as path from 'path';

import {expect, test} from 'vitest';

import {
  ConfigError,
  resolveConfig,
  resolveModelField,
  resolveWebhook,
} from '@/lib/config/resolve';

import {
  AppConfigInput,
  ModelConfigInput,
  ModelFieldConfig,
  ResolvedModelFieldConfig,
  WebhookConfig,
} from '@/interfaces/config';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const betterAuthInput = {
  enabled: true,
  secret: 'a-very-long-secret-used-for-testing-purposes!!',
} as const;

const simpleUserModel = {
  fields: {
    id: {type: 'integer'},
    email: {type: 'string'},
  } as Record<string, ModelFieldConfig>,
};

function devInput(overrides: Partial<AppConfigInput> = {}): AppConfigInput {
  return {
    application: {name: 'rocket', baseURL: 'https://auth.example.com'},
    data: {models: {}},
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Minimal dev config
// ---------------------------------------------------------------------------

test('minimal dev config resolves every section densely', () => {
  const config = resolveConfig(devInput(), {mode: 'dev'});

  // application
  expect(config.application).toEqual({
    name: 'rocket',
    baseURL: 'https://auth.example.com',
    logLevel: 'info',
    rateLimit: {
      enabled: false,
      max: 100,
      timeWindow: '1m',
      rateLimitHealthAPI: false,
    },
    dangerouslyOverrideDefaultVariant: 'v1',
    magicVariables: {},
    cors: {
      enabled: false,
      origins: [],
      methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
      exposedHeaders: [],
      credentials: false,
      maxAge: 86400,
      routes: [],
    },
    healthCheck: {
      enabled: true,
      path: '/api/health',
    },
  });

  // docs enabled in dev
  expect(config.docs.openapi.enabled).toBe(true);
  expect(config.docs.openapi.path).toBe('/docs');
  expect(config.docs.openapi.info).toEqual({title: 'rocket', version: '1.0.0'});

  // default sqlite database
  expect(config.infrastructure.database).toEqual({
    engine: 'sqlite',
    connection: {url: './database.db'},
    timeout: 10000,
  });

  // memory cache
  expect(config.infrastructure.cache).toEqual({engine: 'memory'});

  // data passes through densely
  expect(config.data).toEqual({models: {}});

  // authentication disabled
  expect(config.authentication).toEqual({enabled: false});

  // rbac disabled
  expect(config.rbac).toEqual({enabled: false});

  // pass-through sections
  expect(config.apis).toEqual({});
  expect(config.customEndpoints).toEqual({});
  expect(config.integrations).toEqual({});
  expect(config.apiVariants).toEqual({});
});

// ---------------------------------------------------------------------------
// Prod database rules
// ---------------------------------------------------------------------------

test('prod mode without a database throws a clear error', () => {
  expect(() =>
    resolveConfig({data: {models: {}}} as AppConfigInput, {mode: 'prod'}),
  ).toThrow('Config error: infrastructure.database is required in prod mode');
});

test('prod mode with a database resolves with a default timeout', () => {
  const config = resolveConfig(
    {
      application: {name: 'rocket'},
      infrastructure: {
        database: {
          engine: 'postgres',
          connection: {url: 'postgresql://localhost/db'},
        },
      },
      data: {models: {}},
    },
    {mode: 'prod'},
  );

  expect(config.infrastructure.database).toEqual({
    engine: 'postgres',
    connection: {url: 'postgresql://localhost/db'},
    timeout: 10000,
  });

  // docs disabled in prod unless explicitly enabled
  expect(config.docs.openapi.enabled).toBe(false);
});

test('prod mode keeps an explicit database timeout', () => {
  const config = resolveConfig(
    {
      application: {name: 'rocket'},
      infrastructure: {
        database: {
          engine: 'sqlite',
          connection: {url: './data.db'},
          timeout: 5000,
        },
      },
      data: {models: {}},
    },
    {mode: 'prod'},
  );

  expect(config.infrastructure.database).toEqual({
    engine: 'sqlite',
    connection: {url: './data.db'},
    timeout: 5000,
  });
});

test('resolves migrations directory relative to configDir and defaults dangerouslyAllowDDL to false', () => {
  const config = resolveConfig(
    {
      application: {name: 'rocket'},
      infrastructure: {
        database: {
          engine: 'postgres',
          connection: {url: 'postgresql://localhost/db'},
          migrations: {
            directory: './custom-migrations',
          },
        },
      },
      data: {models: {}},
    },
    {mode: 'prod', configDir: '/custom/config/dir'},
  );

  expect(config.infrastructure.database.migrations).toEqual({
    directory: '/custom/config/dir/custom-migrations',
    dangerouslyAllowDDL: false,
  });
});

test('resolves migrations directory relative to process.cwd() when configDir is omitted', () => {
  const config = resolveConfig(
    {
      application: {name: 'rocket'},
      infrastructure: {
        database: {
          engine: 'postgres',
          connection: {url: 'postgresql://localhost/db'},
          migrations: {
            directory: './custom-migrations',
            dangerouslyAllowDDL: true,
          },
        },
      },
      data: {models: {}},
    },
    {mode: 'prod'},
  );

  expect(config.infrastructure.database.migrations).toEqual({
    directory: path.resolve(process.cwd(), './custom-migrations'),
    dangerouslyAllowDDL: true,
  });
});

test('preserves absolute migrations directory', () => {
  const absoluteDir = path.resolve('/var/migrations');
  const config = resolveConfig(
    {
      application: {name: 'rocket'},
      infrastructure: {
        database: {
          engine: 'sqlite',
          connection: {url: './data.db'},
          migrations: {
            directory: absoluteDir,
          },
        },
      },
      data: {models: {}},
    },
    {mode: 'dev', configDir: '/some/other/dir'},
  );

  expect(config.infrastructure.database.migrations?.directory).toBe(
    absoluteDir,
  );
  expect(config.infrastructure.database.migrations?.dangerouslyAllowDDL).toBe(
    false,
  );
});

test('overrides dangerouslyAllowDDL to true when passed in cliOptions', () => {
  const config = resolveConfig(
    {
      application: {name: 'rocket'},
      infrastructure: {
        database: {
          engine: 'postgres',
          connection: {url: 'postgresql://localhost/db'},
          migrations: {
            directory: './custom-migrations',
            dangerouslyAllowDDL: false,
          },
        },
      },
      data: {models: {}},
    },
    {mode: 'prod', cliOptions: {dangerouslyAllowDdl: true}},
  );

  expect(config.infrastructure.database.migrations?.dangerouslyAllowDDL).toBe(
    true,
  );
});

test('dev mode keeps an explicit database engine and url', () => {
  const config = resolveConfig(
    devInput({
      infrastructure: {
        database: {
          engine: 'postgres',
          connection: {url: 'postgresql://localhost/db'},
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.infrastructure.database).toEqual({
    engine: 'postgres',
    connection: {url: 'postgresql://localhost/db'},
    timeout: 10000,
  });
});

// ---------------------------------------------------------------------------
// Explicit falsy values are preserved
// ---------------------------------------------------------------------------

test('explicit false / 0 / "" values are never replaced', () => {
  const config = resolveConfig(
    devInput({
      application: {
        name: 'rocket',
        logLevel: 'warn',
        rateLimit: {enabled: false, max: 1, timeWindow: '5m'},
        magicVariables: {
          count: 0,
          flag: false,
          label: '',
        },
      },
      docs: {
        openapi: {enabled: false, path: '/api-docs'},
      },
      data: {
        models: {
          users: {
            timestamps: true,
            fields: {
              id: {type: 'integer', primaryKey: true, autoIncrement: true},
              active: {type: 'boolean', default: false},
              rank: {type: 'integer', default: 0},
              note: {type: 'string', default: ''},
            },
          },
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.application.logLevel).toBe('warn');
  expect(config.application.rateLimit).toEqual({
    enabled: false,
    max: 1,
    timeWindow: '5m',
    rateLimitHealthAPI: false,
  });
  expect(config.application.magicVariables).toEqual({
    count: 0,
    flag: false,
    label: '',
  });
  expect(config.docs.openapi.enabled).toBe(false);
  expect(config.docs.openapi.path).toBe('/api-docs');
  expect(config.data.models.users.timestamps).toBe(true);

  const fields = config.data.models.users.fields;
  expect(fields.active.default).toBe(false);
  expect(fields.rank.default).toBe(0);
  expect(fields.note.default).toBe('');
});

// ---------------------------------------------------------------------------
// Absence sentinels
// ---------------------------------------------------------------------------

test('absence sentinels stay absent (undefined, not materialised)', () => {
  const config = resolveConfig(
    devInput({
      data: {
        models: {
          users: {
            fields: {
              id: {type: 'integer'},
              email: {type: 'string', values: ['a', 'b']},
            },
            indexes: {},
            relations: {
              author: {
                type: 'belongsTo',
                model: 'posts',
                localField: 'authorId',
                foreignField: 'id',
              },
            },
          },
        },
      },
      apis: {
        'model.v1.users.index.getAll': {},
      },
    }),
    {mode: 'dev'},
  );

  const users = config.data.models.users;
  expect(users.validation).toBeUndefined();
  expect('validation' in users).toBe(false);

  const field = users.fields.id as ResolvedModelFieldConfig;
  expect('default' in field).toBe(false);
  expect('values' in field).toBe(false);

  const emailField = users.fields.email;
  expect(emailField.values).toEqual(['a', 'b']);

  const relation = users.relations.author;
  expect('onDelete' in relation).toBe(false);
  expect('onUpdate' in relation).toBe(false);

  // docs metadata is never materialised
  expect('description' in config.docs.openapi.info).toBe(false);
  expect('termsOfService' in config.docs.openapi.info).toBe(false);
  expect('contact' in config.docs.openapi.info).toBe(false);
  expect('license' in config.docs.openapi.info).toBe(false);

  // apis entries stay sparse; only user-provided keys exist
  const apiEntry = config.apis['model.v1.users.index.getAll'];
  expect('enabled' in apiEntry).toBe(false);
  expect('tags' in apiEntry).toBe(false);
  expect('supportedQueries' in apiEntry).toBe(false);
  expect('supportedAggregations' in apiEntry).toBe(false);
  expect('authorization' in apiEntry).toBe(false);
  expect('bypassSecret' in apiEntry).toBe(false);
});

// ---------------------------------------------------------------------------
// Field / index / model templates
// ---------------------------------------------------------------------------

test('fields are dense with template defaults', () => {
  const field = resolveModelField({type: 'string'});

  expect(field).toEqual({
    type: 'string',
    primaryKey: false,
    autoIncrement: false,
    nullable: true,
    unique: false,
    secret: false,
    apis: [],
    query: [],
    aggregations: [],
  });
});

test('field overrides and optional values are preserved', () => {
  const field = resolveModelField({
    type: 'enum',
    primaryKey: true,
    autoIncrement: true,
    nullable: false,
    unique: true,
    secret: true,
    apis: ['index', 'edit'],
    query: ['eq', 'in'],
    aggregations: ['count'],
    values: ['x', 'y'],
    default: 'x',
  } as ResolvedModelFieldConfig);

  expect(field.primaryKey).toBe(true);
  expect(field.autoIncrement).toBe(true);
  expect(field.nullable).toBe(false);
  expect(field.unique).toBe(true);
  expect(field.secret).toBe(true);
  expect(field.apis).toEqual(['index', 'edit']);
  expect(field.query).toEqual(['eq', 'in']);
  expect(field.aggregations).toEqual(['count']);
  expect(field.values).toEqual(['x', 'y']);
  expect(field.default).toBe('x');
});

test('default: null is preserved (key-visible absence vs null)', () => {
  const field = resolveModelField({type: 'string', default: null});
  expect('default' in field).toBe(true);
  expect(field.default).toBeNull();
});

test('field with present-but-falsy values resolves to an empty list', () => {
  const field = resolveModelField({
    type: 'string',
    values: undefined as unknown as string[],
  });
  expect('values' in field).toBe(true);
  expect(field.values).toEqual([]);
});

test('model and data tolerate missing fields at runtime', () => {
  const config = resolveConfig(
    {
      data: {
        models: {users: {}} as unknown as Record<string, ModelConfigInput>,
      },
    } as AppConfigInput,
    {mode: 'dev'},
  );

  expect(config.data.models.users.fields).toEqual({});
  expect(config.data.models.users.indexes).toEqual({});
  expect(config.data.models.users.relations).toEqual({});
  expect(config.data.models.users.timestamps).toBe(false);
});

test('resolver tolerates an absent data section', () => {
  const config = resolveConfig({} as AppConfigInput, {mode: 'dev'});

  expect(config.data).toEqual({models: {}});
});

test('models get dense templates for missing sections', () => {
  const config = resolveConfig(
    devInput({
      data: {models: {users: simpleUserModel}},
    }),
    {mode: 'dev'},
  );

  const users = config.data.models.users;
  expect(users.timestamps).toBe(false);
  expect(users.indexes).toEqual({});
  expect(users.relations).toEqual({});
});

test('index unique defaults to false', () => {
  const config = resolveConfig(
    devInput({
      data: {
        models: {
          users: {
            fields: simpleUserModel.fields,
            indexes: {
              email_idx: {fields: ['email']},
            },
          },
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.data.models.users.indexes.email_idx).toEqual({
    fields: ['email'],
    unique: false,
  });
});

test('explicit index unique and relations are preserved', () => {
  const config = resolveConfig(
    devInput({
      data: {
        models: {
          users: {
            fields: simpleUserModel.fields,
            indexes: {
              email_idx: {fields: ['email'], unique: true},
            },
            relations: {
              author: {
                type: 'belongsTo',
                model: 'posts',
                localField: 'authorId',
                foreignField: 'id',
                onDelete: 'cascade',
                onUpdate: 'set null',
              },
            },
          },
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.data.models.users.indexes.email_idx).toEqual({
    fields: ['email'],
    unique: true,
  });

  expect(config.data.models.users.relations.author).toEqual({
    type: 'belongsTo',
    model: 'posts',
    localField: 'authorId',
    foreignField: 'id',
    onDelete: 'cascade',
    onUpdate: 'set null',
  });
});

test('model validation stays optional but passes through when present', () => {
  const validation = {type: 'object', required: ['email']};
  const config = resolveConfig(
    devInput({
      data: {
        models: {
          users: {...simpleUserModel, validation},
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.data.models.users.validation).toEqual(validation);
});

// ---------------------------------------------------------------------------
// Nested application / rateLimit / docs fills
// ---------------------------------------------------------------------------

test('partial rateLimit is filled with defaults', () => {
  const config = resolveConfig(
    devInput({
      application: {name: 'rocket', rateLimit: {enabled: true}},
    }),
    {mode: 'dev'},
  );

  expect(config.application.rateLimit).toEqual({
    enabled: true,
    max: 100,
    timeWindow: '1m',
    rateLimitHealthAPI: false,
  });
});

test('full rateLimit and magicVariables pass through', () => {
  const magicVariables = {defaultOrg: 'rocket-oss'};
  const config = resolveConfig(
    devInput({
      application: {
        name: 'rocket',
        rateLimit: {
          enabled: true,
          max: 1000,
          timeWindow: '15m',
          rateLimitHealthAPI: true,
        },
        dangerouslyOverrideDefaultVariant: 'v2',
        magicVariables,
      },
    }),
    {mode: 'dev'},
  );

  expect(config.application.rateLimit).toEqual({
    enabled: true,
    max: 1000,
    timeWindow: '15m',
    rateLimitHealthAPI: true,
  });
  expect(config.application.dangerouslyOverrideDefaultVariant).toBe('v2');
  expect(config.application.magicVariables).toEqual(magicVariables);
});

test('healthCheck resolution uses defaults or accepts overrides', () => {
  const custom = resolveConfig(
    devInput({
      application: {
        name: 'rocket',
        healthCheck: {
          enabled: false,
          path: '/custom-health',
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(custom.application.healthCheck).toEqual({
    enabled: false,
    path: '/custom-health',
  });
});

test('partial docs fill from mode + application name', () => {
  const config = resolveConfig(
    devInput({
      docs: {
        openapi: {
          path: '/api/docs',
          info: {
            title: 'My API',
            description: 'Description',
          },
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.docs.openapi.enabled).toBe(true);
  expect(config.docs.openapi.path).toBe('/api/docs');
  expect(config.docs.openapi.info).toEqual({
    title: 'My API',
    description: 'Description',
    version: '1.0.0',
  });
});

test('docs metadata passes through when provided', () => {
  const config = resolveConfig(
    devInput({
      docs: {
        openapi: {
          enabled: true,
          info: {
            title: 'My API',
            version: 'v2',
            termsOfService: 'https://example.com/terms',
            contact: {name: 'John', email: 'a@b.com'},
            license: {name: 'MIT'},
          },
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.docs.openapi.info.termsOfService).toBe(
    'https://example.com/terms',
  );
  expect(config.docs.openapi.info.contact).toEqual({
    name: 'John',
    email: 'a@b.com',
  });
  expect(config.docs.openapi.info.license).toEqual({name: 'MIT'});
});

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

test('absent cache resolves to memory engine', () => {
  const config = resolveConfig(devInput(), {mode: 'dev'});
  expect(config.infrastructure.cache).toEqual({engine: 'memory'});
});

test('redis cache gets a default timeout (no 5000 drift)', () => {
  const config = resolveConfig(
    devInput({
      infrastructure: {
        database: {engine: 'sqlite', connection: {url: './data.db'}},
        cache: {engine: 'redis', connection: {url: 'redis://localhost'}},
      },
    }),
    {mode: 'dev'},
  );

  expect(config.infrastructure.cache).toEqual({
    engine: 'redis',
    connection: {url: 'redis://localhost'},
    timeout: 10000,
  });
});

test('redis cache timeout is preserved and memory cache is normalized', () => {
  const config = resolveConfig(
    devInput({
      infrastructure: {
        database: {engine: 'sqlite', connection: {url: './data.db'}},
        cache: {
          engine: 'redis',
          connection: {url: 'redis://localhost'},
          timeout: 2000,
        },
      },
    }),
    {mode: 'dev'},
  );
  expect(config.infrastructure.cache).toEqual({
    engine: 'redis',
    connection: {url: 'redis://localhost'},
    timeout: 2000,
  });

  const memoryConfig = resolveConfig(
    devInput({
      infrastructure: {
        database: {engine: 'sqlite', connection: {url: './data.db'}},
        cache: {engine: 'memory'} as never,
      },
    }),
    {mode: 'dev'},
  );
  expect(memoryConfig.infrastructure.cache).toEqual({engine: 'memory'});
});

test('memcached cache gets a default timeout and preserves the url', () => {
  const config = resolveConfig(
    devInput({
      infrastructure: {
        database: {engine: 'sqlite', connection: {url: './data.db'}},
        cache: {
          engine: 'memcached',
          connection: {url: 'localhost:11211'},
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.infrastructure.cache).toEqual({
    engine: 'memcached',
    connection: {url: 'localhost:11211'},
    timeout: 10000,
  });
});

test('memcached cache timeout is preserved', () => {
  const config = resolveConfig(
    devInput({
      infrastructure: {
        database: {engine: 'sqlite', connection: {url: './data.db'}},
        cache: {
          engine: 'memcached',
          connection: {url: 'memcached://localhost:11211'},
          timeout: 3000,
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.infrastructure.cache).toEqual({
    engine: 'memcached',
    connection: {url: 'memcached://localhost:11211'},
    timeout: 3000,
  });
});

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

test('authentication defaults to disabled when absent', () => {
  const config = resolveConfig(devInput(), {mode: 'dev'});
  expect(config.authentication).toEqual({enabled: false});
});

test('explicitly disabled authentication never materialises auth models', () => {
  const config = resolveConfig(
    devInput({
      authentication: {enabled: false},
    }),
    {mode: 'dev'},
  );

  expect(config.authentication).toEqual({enabled: false});
  expect(config.data.models.users).toBeUndefined();
});

test('better-auth config resolves defaults and injects core auth models', () => {
  const config = resolveConfig(
    devInput({
      authentication: betterAuthInput,
    }),
    {mode: 'dev'},
  );

  const auth = config.authentication;
  expect(auth.enabled).toBe(true);
  if (!auth.enabled) throw new Error('authentication should be enabled');

  expect(auth.secret).toBe(betterAuthInput.secret);
  expect(config.application.baseURL).toBe('https://auth.example.com');
  expect(auth.delivery).toBe('cookie');
  expect(auth.trustedOrigins).toEqual([]);
  expect(auth.session.expiresIn).toBe('7d');
  expect(auth.session.updateAge).toBe('1d');
  expect(auth.session.storeInDatabase).toBe(true);
  expect(auth.session.cookie.httpOnly).toBe(true);
  expect(auth.session.cookie.sameSite).toBe('lax');
  expect(auth.providers.emailAndPassword.enabled).toBe(true);
  expect(auth.providers.emailAndPassword.requireEmailVerification).toBe(true);
  expect(auth.apiKey.enabled).toBe(false);
  expect(auth.mfa.enabled).toBe(false);
  expect(auth.rateLimit.enabled).toBe(false);

  expect(Object.keys(config.data.models).sort()).toEqual([
    'accounts',
    'sessions',
    'users',
    'verifications',
  ]);
  expect(config.data.models.users.disableModelAPIs).toBe(true);
  expect(config.data.models.sessions.disableModelAPIs).toBe(true);
  expect(config.data.models.users.fields.twoFactorEnabled).toBeUndefined();
});

test('injects apikeys, twoFactors, twoFactorEnabled, and rbac.roleField when enabled', () => {
  const config = resolveConfig(
    devInput({
      authentication: {
        ...betterAuthInput,
        delivery: 'both',
        trustedOrigins: ['https://app.example.com'],
        session: {
          expiresIn: '14d',
          updateAge: '2d',
          storeInDatabase: false,
          cookie: {
            prefix: 'ross',
            secure: true,
            httpOnly: false,
            sameSite: 'strict',
            domain: '.example.com',
          },
        },
        providers: {
          emailAndPassword: {
            enabled: true,
            requireEmailVerification: false,
            minPasswordLength: 10,
            maxPasswordLength: 64,
            otpExpiresIn: '10m',
          },
          social: {
            google: {
              clientId: 'cid',
              clientSecret: 'csec',
              scopes: ['email'],
            },
          },
        },
        apiKey: {
          enabled: true,
          defaultExpiresIn: '30d',
          prefix: 'rk_',
        },
        mfa: {
          enabled: true,
          otpPeriod: '3m',
          issuer: 'RossApp',
        },
        rateLimit: {
          enabled: true,
          window: 120,
          max: 50,
        },
      },
      rbac: {
        enabled: true,
        roleField: 'role',
        defaultRole: 'member',
        roles: {
          admin: {includes: ['*']},
          member: {},
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.data.models.apikeys).toBeDefined();
  expect(config.data.models.twoFactors).toBeDefined();
  expect(config.data.models.users.fields.twoFactorEnabled).toBeDefined();
  expect(config.data.models.users.fields.role).toBeDefined();
  expect(config.data.models.users.fields.role.type).toBe('enum');
  expect(config.data.models.users.fields.role.values).toEqual([
    'admin',
    'member',
  ]);
  expect(config.data.models.users.fields.role.default).toBe('member');
});

test('merges custom fields, indexes, relations, and disableModelAPIs on data.models.users', () => {
  const config = resolveConfig(
    devInput({
      authentication: betterAuthInput,
      data: {
        models: {
          users: {
            disableModelAPIs: false,
            fields: {
              bio: {type: 'text'},
            },
            indexes: {
              idx_users_bio: {fields: ['bio'], unique: false},
            },
          },
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(config.data.models.users.disableModelAPIs).toBe(false);
  expect(config.data.models.users.fields.email).toBeDefined();
  expect(config.data.models.users.fields.bio).toBeDefined();
  expect(config.data.models.users.indexes.idx_users_bio).toBeDefined();
});

test('throws ConfigError when user declares reserved auth model or overrides locked user field', () => {
  expect(() =>
    resolveConfig(
      devInput({
        authentication: betterAuthInput,
        data: {
          models: {
            sessions: {
              fields: {id: {type: 'string', primaryKey: true}},
            },
          },
        },
      }),
      {mode: 'dev'},
    ),
  ).toThrow(ConfigError);

  expect(() =>
    resolveConfig(
      devInput({
        authentication: betterAuthInput,
        data: {
          models: {
            users: {
              fields: {email: {type: 'text'}},
            },
          },
        },
      }),
      {mode: 'dev'},
    ),
  ).toThrow(ConfigError);
});

test('resolveWebhook fills missing boolean flags with false', () => {
  const resolved = resolveWebhook({
    url: 'https://example.com/hook',
    data: ['body'],
  } as unknown as WebhookConfig);

  expect(resolved).toEqual({
    url: 'https://example.com/hook',
    data: ['body'],
    triggerOnRequest: false,
    triggerOnResponse: false,
  });
});

test('resolveWebhook defaults missing data array to []', () => {
  const resolved = resolveWebhook({
    url: 'https://example.com/hook',
    triggerOnRequest: true,
    triggerOnResponse: false,
  } as unknown as WebhookConfig);

  expect(resolved.data).toEqual([]);
});

test('rbac defaults to disabled and clones enabled configuration', () => {
  expect(resolveConfig(devInput(), {mode: 'dev'}).rbac).toEqual({
    enabled: false,
  });

  const enabled = resolveConfig(
    devInput({
      rbac: {
        enabled: true,
        roleField: 'role',
        defaultRole: 'viewer',
        roles: {viewer: {}},
      },
    }),
    {mode: 'dev'},
  );
  expect(enabled.rbac.enabled).toBe(true);
});

test('resolveConfig clones apis, customEndpoints, integrations, and apiVariants', () => {
  const input = devInput({
    apis: {'model.v1.users.unknown.getAll': {enabled: false}},
    customEndpoints: {
      ping: {
        method: 'GET',
        path: '/ping',
        description: 'ping',
        handler: {type: 'sql', sql: 'SELECT 1'},
      },
    },
    integrations: {email: {provider: 'dummy'}},
    apiVariants: {'model.v1.users.unknown.getAll': {variants: ['v2']}},
  });

  const resolved = resolveConfig(input, {mode: 'dev'});

  expect(resolved.apis).toEqual(input.apis);
  expect(resolved.apis).not.toBe(input.apis);
  expect(resolved.customEndpoints).toEqual(input.customEndpoints);
  expect(resolved.integrations).toEqual(input.integrations);
  expect(resolved.apiVariants).toEqual(input.apiVariants);
});

test('preserves explicit database timeout and explicit cache timeout', () => {
  const resolved = resolveConfig(
    devInput({
      infrastructure: {
        database: {
          engine: 'postgres',
          connection: {url: 'postgres://localhost/db'},
          timeout: 2500,
        },
        cache: {
          engine: 'redis',
          connection: {url: 'redis://localhost:6379'},
          timeout: 3500,
        },
      },
    }),
    {mode: 'dev'},
  );

  expect(resolved.infrastructure.database.timeout).toBe(2500);
  if (resolved.infrastructure.cache.engine !== 'redis') {
    throw new Error('expected redis');
  }
  expect(resolved.infrastructure.cache.timeout).toBe(3500);
});

test('resolveModelField preserves explicit apis, query, and aggregations', () => {
  const field = resolveModelField({
    type: 'string',
    apis: ['search'],
    query: ['eq'],
    aggregations: ['count'],
  });

  expect(field.apis).toEqual(['search']);
  expect(field.query).toEqual(['eq']);
  expect(field.aggregations).toEqual(['count']);
});

test('resolveModel defaults missing fields, indexes, and relations to empty objects', () => {
  const resolved = resolveConfig(
    {
      application: {name: 'rocket'},
      data: {
        models: {
          empty: {
            fields: undefined as unknown as Record<string, ModelFieldConfig>,
          } as unknown as ModelConfigInput,
        },
      },
    },
    {mode: 'dev'},
  );

  expect(resolved.data.models.empty.fields).toEqual({});
  expect(resolved.data.models.empty.indexes).toEqual({});
  expect(resolved.data.models.empty.relations).toEqual({});
});
