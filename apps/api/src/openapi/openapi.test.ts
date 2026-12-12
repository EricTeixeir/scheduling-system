import {
  idParamsSchema,
  localDateSchema,
  problemDetailsSchema,
  uuidSchema,
} from '@scheduling/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../http/csrf';
import { IDEMPOTENCY_KEY_HEADER } from '../http/idempotency-key';
import { buildTestApp } from '../test/build-test-app';
import { ADMIN_EMAIL, loginOrRegisterClient, startTestServer } from '../test/http-client';
import { API_OPERATIONS, OPENAPI_PATH, type ApiOperation } from './api-operations';
import {
  assertAdminOperationsRequireAdmin,
  assertRoutesMatchOperations,
} from './documented-routes';
import { buildOpenApiDocument, openApiPath } from './openapi-document';

const ANY_ID = '7d0f8a52-2f6b-4c2e-9a8e-3b1f5c6d7e8f';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp();
});

afterAll(async () => {
  await app.close();
});

describe('assertRoutesMatchOperations', () => {
  const login = { method: 'post', path: '/api/auth/login', access: 'public', status: 200 } as const;

  it('accepts routes that match the operations', () => {
    expect(() => {
      assertRoutesMatchOperations(new Set(['POST /api/auth/login']), [login]);
    }).not.toThrow();
  });

  it('names a route without an operation and an operation without a route', () => {
    expect(() => {
      assertRoutesMatchOperations(new Set(['GET /api/new']), [login]);
    }).toThrow(/without an operation: GET \/api\/new\..*without a route: POST \/api\/auth\/login/);
  });
});

describe('assertAdminOperationsRequireAdmin', () => {
  const summary = {
    method: 'get',
    path: '/api/admin/appointments/summary',
    access: 'ADMIN',
    status: 200,
  } as const;

  it('accepts admin operations restricted to ADMIN and ignores other paths', () => {
    expect(() => {
      assertAdminOperationsRequireAdmin([
        summary,
        { method: 'get', path: '/api/administrators', access: 'public', status: 200 },
      ]);
    }).not.toThrow();
  });

  it('names every admin operation that is not restricted to ADMIN', () => {
    expect(() => {
      assertAdminOperationsRequireAdmin([
        summary,
        { ...summary, access: 'any' },
        { method: 'get', path: '/api/admin', access: 'public', status: 200 },
      ]);
    }).toThrow(
      "must have access 'ADMIN': GET /api/admin/appointments/summary (any), GET /api/admin (public)",
    );
  });
});

describe(`GET ${OPENAPI_PATH}`, () => {
  it('serves the document without a session, securing only the session operations', async () => {
    const response = await app.inject(OPENAPI_PATH);
    expect(response.statusCode).toBe(200);
    const document = response.json<{ paths: Record<string, Record<string, { security?: [] }>> }>();
    const secured = Object.values(document.paths)
      .flatMap((operations) => Object.values(operations))
      .filter((operation) => operation.security !== undefined);
    expect(secured).toHaveLength(
      Object.values(API_OPERATIONS).filter(({ access }) => access !== 'public').length,
    );
    expect(document.paths['/api/appointments/{id}/cancel']).toBeDefined();
  });
});

describe('parameter examples', () => {
  interface Parameter {
    name: string;
    in: string;
    example?: unknown;
    schema: { example?: unknown; enum?: unknown[] };
  }
  const document = buildOpenApiDocument() as unknown as {
    paths: Record<string, Record<string, { parameters?: Parameter[] }>>;
  };

  function examplesOf(operation: ApiOperation, location: string): Record<string, unknown> {
    const parameters = document.paths[openApiPath(operation.path)]?.[operation.method]?.parameters;
    const examples = (parameters ?? [])
      .filter((parameter) => parameter.in === location && parameter.schema.enum === undefined)
      .map((parameter) => [parameter.name, parameter.example] as const);
    expect(examples.filter(([, example]) => example === undefined)).toEqual([]);
    return Object.fromEntries(examples);
  }

  it.each(Object.entries<ApiOperation>(API_OPERATIONS))(
    '%s documents examples its own schemas accept',
    (_name, operation) => {
      if (operation.params) {
        expect(operation.params.safeParse(examplesOf(operation, 'path')).error).toBeUndefined();
      }
      if (operation.query) {
        expect(operation.query.safeParse(examplesOf(operation, 'query')).error).toBeUndefined();
      }
      if (operation.idempotencyKey) {
        const { [IDEMPOTENCY_KEY_HEADER]: key } = examplesOf(operation, 'header');
        expect(uuidSchema.safeParse(key).error).toBeUndefined();
      }
    },
  );

  it('leaves validation unchanged', () => {
    expect(idParamsSchema.safeParse({ id: 'x' }).success).toBe(false);
    expect(uuidSchema.safeParse('id').success).toBe(false);
    expect(localDateSchema.safeParse('2027-02-30').success).toBe(false);
  });
});

describe('every operation that requires a session', () => {
  const sessionOperations = Object.values(API_OPERATIONS).filter(
    ({ access }) => access !== 'public',
  );

  it.each(sessionOperations.map(({ method, path }) => [method, path] as const))(
    '%s %s answers 401 without a session',
    async (method, path) => {
      const response = await app.inject({
        method,
        url: path.replace(':id', ANY_ID),
        headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      });
      expect(response.statusCode).toBe(401);
      expect(problemDetailsSchema.parse(response.json()).code).toBe('UNAUTHENTICATED');
    },
  );
});

describe('operations called with a session', () => {
  let server: FastifyInstance;
  let clientCookie: string;
  let adminCookie: string;

  beforeAll(async () => {
    server = (await startTestServer()).app;
    clientCookie = await loginOrRegisterClient(server, 'maria@example.com');
    adminCookie = await loginOrRegisterClient(server, ADMIN_EMAIL);
  });

  afterAll(async () => {
    await server.close();
  });

  function call({ method, path }: ApiOperation, cookie: string) {
    return server.inject({
      method,
      url: path.replace(':id', ANY_ID),
      headers: { cookie, [CSRF_HEADER]: CSRF_HEADER_VALUE },
      ...(method !== 'get' && { payload: {} }),
    });
  }

  function errorPaths(response: LightMyRequestResponse): string[] {
    if (!String(response.headers['content-type']).startsWith('application/problem+json')) return [];
    return (problemDetailsSchema.parse(response.json()).errors ?? []).map(({ path }) => path);
  }

  const protectedOperations = Object.entries(API_OPERATIONS).filter(
    ([, { access }]) => access !== 'public',
  );

  it.each(protectedOperations)(
    '%s asks for an Idempotency-Key exactly when the registry says so',
    async (_name, operation) => {
      const response = await call(
        operation,
        operation.access === 'ADMIN' ? adminCookie : clientCookie,
      );
      if ('idempotencyKey' in operation) {
        expect(response.statusCode).toBe(400);
        expect(errorPaths(response)).toContain(IDEMPOTENCY_KEY_HEADER);
      } else {
        expect(errorPaths(response)).not.toContain(IDEMPOTENCY_KEY_HEADER);
      }
    },
  );

  it.each(
    protectedOperations.filter(([, { access }]) => access === 'CLIENT' || access === 'ADMIN'),
  )('%s answers 403 to the other role', async (_name, operation) => {
    const response = await call(
      operation,
      operation.access === 'ADMIN' ? clientCookie : adminCookie,
    );
    expect(response.statusCode).toBe(403);
  });
});
