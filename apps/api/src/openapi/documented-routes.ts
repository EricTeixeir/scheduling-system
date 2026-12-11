import type { FastifyInstance } from 'fastify';

import { ADMIN_PATH_PREFIX, API_OPERATIONS, type ApiOperation } from './api-operations';

const UNDOCUMENTED_METHODS = new Set(['HEAD', 'OPTIONS']);

function routeKey(method: string, url: string): string {
  const path = url.length > 1 ? url.replace(/\/$/, '') : url;
  return `${method.toUpperCase()} ${path}`;
}

export function collectRoutes(app: FastifyInstance): Set<string> {
  const routes = new Set<string>();
  app.addHook('onRoute', ({ method, url }) => {
    for (const each of [method].flat()) {
      if (!UNDOCUMENTED_METHODS.has(each)) routes.add(routeKey(each, url));
    }
  });
  return routes;
}

export function assertRoutesMatchOperations(
  routes: ReadonlySet<string>,
  operations: readonly ApiOperation[] = Object.values(API_OPERATIONS),
): void {
  const documented = new Set(operations.map(({ method, path }) => routeKey(method, path)));
  const undocumented = [...routes].filter((route) => !documented.has(route));
  const missing = [...documented].filter((route) => !routes.has(route));
  if (undocumented.length > 0 || missing.length > 0) {
    throw new Error(
      `OpenAPI registry (src/openapi/api-operations.ts) is out of sync. Routes without an operation: ${undocumented.join(', ') || 'none'}. Operations without a route: ${missing.join(', ') || 'none'}.`,
    );
  }
}

function isAdminPath(path: string): boolean {
  return path === ADMIN_PATH_PREFIX || path.startsWith(`${ADMIN_PATH_PREFIX}/`);
}

export function assertAdminOperationsRequireAdmin(
  operations: readonly ApiOperation[] = Object.values(API_OPERATIONS),
): void {
  const open = operations.filter(({ path, access }) => isAdminPath(path) && access !== 'ADMIN');
  if (open.length > 0) {
    const names = open.map(({ method, path, access }) => `${routeKey(method, path)} (${access})`);
    throw new Error(
      `Operations under ${ADMIN_PATH_PREFIX} must have access 'ADMIN': ${names.join(', ')}.`,
    );
  }
}
