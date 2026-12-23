import {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';

import {
  filterManagedTimestampFields,
  MANAGED_TIMESTAMP_FIELDS,
} from '@/lib/schema/fields';
import {normalizeSchemaForAjv} from '@/lib/schema/normalize';
import {mapDataTypeToJsonSchema} from '@/lib/schema/types';

import {ModelBody, ModelConfig} from '@/interfaces/config';

/**
 * Build (or reuse) the JSON schema for a POST body based on the model.
 *
 * Rules for generated schema:
 * - Every field is included in `properties`.
 * - `required` includes fields that are NOT marked `nullable` and have NO `default`.
 * - If `model.validation` is provided, it is used verbatim.
 */
export function generateJSONValidationSchema(
  model: ModelConfig,
  options: {
    ignorePrimaryKey?: boolean;
    additionalProperties?: boolean;
    excludeSecretFields?: boolean;
    excludeTimestamps?: boolean;
    excludeFields?: Set<string>;
    forResponse?: boolean;
  } = {},
): Record<string, unknown> {
  if (model.validation) {
    const normalized = normalizeSchemaForAjv(model.validation);
    if (options.excludeTimestamps) {
      stripManagedTimestampProperties(normalized);
    }
    if (options.excludeFields && options.excludeFields.size > 0) {
      stripSchemaProperties(normalized, options.excludeFields);
    }
    return normalized;
  }

  let fields = options.ignorePrimaryKey
    ? Object.entries(model.fields).filter(
        ([, field]) => field.primaryKey !== true,
      )
    : Object.entries(model.fields);

  if (options.excludeSecretFields) {
    fields = fields.filter(([, field]) => !field.secret);
  }

  if (options.excludeTimestamps) {
    fields = filterManagedTimestampFields(fields);
  }

  if (options.excludeFields && options.excludeFields.size > 0) {
    fields = fields.filter(([name]) => !options.excludeFields!.has(name));
  }

  const bodyProperties: Record<string, object> = {};
  for (const [fieldName, field] of fields) {
    bodyProperties[fieldName] = {
      ...mapDataTypeToJsonSchema(field.type, options.forResponse),
      ...(field.type === 'enum' && field.values ? {enum: field.values} : {}),
      description: `Value for ${fieldName}`,
    };
  }

  const required = fields
    .filter(
      ([, field]) => field.nullable !== true && field.default === undefined,
    )
    .map(([fieldName]) => fieldName);

  return {
    type: 'object',
    properties: bodyProperties,
    ...(required.length > 0 ? {required} : {}),
    ...(options.additionalProperties
      ? {additionalProperties: true}
      : {additionalProperties: false}),
  };
}

export function stripSchemaProperties(
  schema: Record<string, unknown>,
  names: Iterable<string>,
): void {
  const excluded = new Set(names);
  const properties = schema.properties as Record<string, unknown> | undefined;
  if (properties) {
    for (const name of excluded) {
      delete properties[name];
    }
  }
  const required = schema.required as string[] | undefined;
  if (required) {
    schema.required = required.filter(name => !excluded.has(name));
  }
}

export function stripManagedTimestampProperties(
  schema: Record<string, unknown>,
): void {
  stripSchemaProperties(schema, MANAGED_TIMESTAMP_FIELDS);
}

/**
 * Build a Fastify preValidation hook that rejects protected auth/RBAC fields
 * before AJV's `removeAdditional` strips them silently.
 */
export function buildProtectedFieldsPreValidation(
  app: FastifyInstance,
  protectedFields: Set<string>,
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request, reply) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return;
    }
    const forbidden = Object.keys(body).filter(key => protectedFields.has(key));
    if (forbidden.length > 0) {
      return reply
        .status(400)
        .send(
          app.buildResponse(
            400,
            `Protected field(s) cannot be written via model API: ${forbidden.join(', ')}`,
            null,
          ),
        );
    }
  };
}

/**
 * Strip any fields from the request body that are not present in the model.
 */
export function stripAdditionalPostFields(
  model: ModelConfig,
  body: ModelBody,
  options: {ignorePrimaryKey?: boolean; excludeFields?: Set<string>} = {},
): ModelBody {
  const allowedFields = options.ignorePrimaryKey
    ? Object.entries(model.fields).filter(
        ([, field]) => field.primaryKey !== true,
      )
    : Object.entries(model.fields);

  const allowed = new Set(
    filterManagedTimestampFields(allowedFields)
      .map(([name]) => name)
      .filter(name => !options.excludeFields?.has(name)),
  );
  const filtered: ModelBody = {};

  for (const [key, value] of Object.entries(body)) {
    if (allowed.has(key)) {
      filtered[key] = value;
    }
  }

  return filtered;
}
