import { problemDetailsSchema } from '@scheduling/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../http/csrf';
import { buildTestApp } from '../test/build-test-app';
import { API_OPERATIONS, OPENAPI_PATH } from './api-operations';
import { assertRoutesMatchOperations } from './documented-routes';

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
