import {
  ResolvedModelConfig,
  ResolvedModelFieldConfig,
} from '@/interfaces/config';

const INJECTED_STORAGE_MODEL = Symbol('ross.injectedStorageModel');

export const INTERNAL_STORAGE_MODEL = 'storage_objects';

function makeField(
  type: string,
  config: Partial<ResolvedModelFieldConfig>,
): ResolvedModelFieldConfig {
  return {
    type: type as ResolvedModelFieldConfig['type'],
    primaryKey: false,
    autoIncrement: false,
    nullable: true,
    unique: false,
    secret: false,
    apis: [],
    query: [],
    aggregations: [],
    ...config,
  };
}

export function buildStorageObjectsModel(): ResolvedModelConfig {
  const resolved: ResolvedModelConfig = {
    timestamps: false,
    disableModelAPIs: true,
    fields: {
      id: makeField('ulid', {primaryKey: true, nullable: false}),
      key: makeField('string', {unique: true, nullable: false}),
      model: makeField('string', {nullable: false}),
      field: makeField('string', {nullable: false}),
      ownerId: makeField('string', {nullable: true}),
      contentType: makeField('string', {nullable: false}),
      size: makeField('integer', {nullable: true}),
      status: makeField('enum', {
        nullable: false,
        values: ['pending', 'attached', 'deleted'],
        default: 'pending',
      }),
      createdAt: makeField('datetime', {nullable: false}),
      expiresAt: makeField('datetime', {nullable: true}),
    },
    indexes: {
      idx_storage_objects_model_field: {
        fields: ['model', 'field'],
        unique: false,
      },
      idx_storage_objects_ownerId: {fields: ['ownerId'], unique: false},
      idx_storage_objects_status: {fields: ['status'], unique: false},
    },
    relations: {},
  };

  Object.defineProperty(resolved, INJECTED_STORAGE_MODEL, {
    value: true,
    enumerable: false,
    configurable: true,
  });

  return resolved;
}

export function isInjectedStorageModel(model: unknown): boolean {
  return (
    typeof model === 'object' &&
    model !== null &&
    Boolean((model as Record<symbol, unknown>)[INJECTED_STORAGE_MODEL])
  );
}
