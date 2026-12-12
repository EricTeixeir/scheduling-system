import { problemDetailsSchema, uuidSchema } from '@scheduling/shared';
import { z } from 'zod';

import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../http/csrf';
import { IDEMPOTENCY_KEY_HEADER } from '../http/idempotency-key';
import { ACCESS_TOKEN_COOKIE } from '../modules/auth/auth-cookies';
import { API_OPERATIONS, type ApiOperation } from './api-operations';

type JsonSchema = z.core.JSONSchema.BaseSchema;

const SESSION_SCHEME = 'sessionCookie';

function jsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  return z.toJSONSchema(schema, { target: 'openapi-3.0', io });
}

export function openApiPath(fastifyPath: string): string {
  return fastifyPath.replace(/:(\w+)/g, '{$1}');
}

// The example sits on the parameter, not in its schema: ZAP's OpenAPI parser turns a schema
// example with format "date" into a Java Date and sends "Fri Jan 15 00:00:00 UTC 2027".
function parameter(
  name: string,
  location: string,
  required: boolean,
  schema: z.core.JSONSchema._JSONSchema,
) {
  if (typeof schema === 'boolean') return { name, in: location, required, schema };
  const { example, ...withoutExample } = schema;
  return {
    name,
    in: location,
    required,
    schema: withoutExample,
    ...(example !== undefined && { example }),
  };
}

function objectParameters(schema: z.ZodType, location: 'path' | 'query') {
  const { properties = {}, required = [] } = jsonSchema(schema, 'input');
  return Object.entries(properties).map(([name, property]) =>
    parameter(name, location, location === 'path' || required.includes(name), property),
  );
}

function headerParameters(operation: ApiOperation) {
  const headers = [];
  if (operation.method !== 'get') {
    headers.push(
      parameter(CSRF_HEADER, 'header', true, { type: 'string', enum: [CSRF_HEADER_VALUE] }),
    );
  }
  if (operation.idempotencyKey) {
    headers.push(
      parameter(IDEMPOTENCY_KEY_HEADER, 'header', true, jsonSchema(uuidSchema, 'input')),
    );
  }
  return headers;
}

function jsonContent(mediaType: string, schema: JsonSchema) {
  return { [mediaType]: { schema } };
}

function toOperation(operation: ApiOperation) {
  const parameters = [
    ...(operation.params ? objectParameters(operation.params, 'path') : []),
    ...(operation.query ? objectParameters(operation.query, 'query') : []),
    ...headerParameters(operation),
  ];
  const success = operation.response
    ? {
        description: 'Success',
        content: jsonContent('application/json', jsonSchema(operation.response, 'output')),
      }
    : { description: 'Success' };
  return {
    ...(parameters.length > 0 && { parameters }),
    ...(operation.body && {
      requestBody: {
        required: true,
        content: jsonContent('application/json', jsonSchema(operation.body, 'input')),
      },
    }),
    ...(operation.access !== 'public' && { security: [{ [SESSION_SCHEME]: [] }] }),
    responses: {
      [String(operation.status)]: success,
      default: {
        description: 'Problem details (RFC 9457)',
        content: jsonContent(
          'application/problem+json',
          jsonSchema(problemDetailsSchema, 'output'),
        ),
      },
    },
  };
}

export function buildOpenApiDocument(
  operations: readonly ApiOperation[] = Object.values(API_OPERATIONS),
) {
  const paths = new Map<string, Record<string, unknown>>();
  for (const operation of operations) {
    const path = openApiPath(operation.path);
    paths.set(path, { ...paths.get(path), [operation.method]: toOperation(operation) });
  }
  return {
    openapi: '3.0.3',
    info: { title: 'Scheduling System API', version: '1.0.0' },
    paths: Object.fromEntries(paths),
    components: {
      securitySchemes: {
        [SESSION_SCHEME]: { type: 'apiKey', in: 'cookie', name: ACCESS_TOKEN_COOKIE },
      },
    },
  };
}
