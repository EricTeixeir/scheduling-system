import { describe, expect, it } from 'vitest';

import { SESSION_CHANGING_PATHS, withoutSessionChangingPaths } from './authenticated-spec';
import { ReportError } from './report-gate';

const SERVED = {
  openapi: '3.0.3',
  paths: {
    '/api/auth/login': { post: {} },
    '/api/auth/register': { post: {} },
    '/api/auth/refresh': { post: {} },
    '/api/auth/logout': { post: {} },
    '/api/auth/me': { get: {} },
    '/api/appointments': { get: {}, post: {} },
  },
  components: { securitySchemes: {} },
};

describe('withoutSessionChangingPaths', () => {
  it('drops login, register, refresh and logout and keeps everything else', () => {
    expect(withoutSessionChangingPaths(SERVED)).toEqual({
      openapi: '3.0.3',
      paths: { '/api/auth/me': { get: {} }, '/api/appointments': { get: {}, post: {} } },
      components: { securitySchemes: {} },
    });
  });

  it('fails when a session-changing path is no longer in the spec, instead of scanning it', () => {
    const paths = Object.fromEntries(
      Object.entries(SERVED.paths).filter(([path]) => path !== '/api/auth/logout'),
    );
    const renamed = { ...SERVED, paths: { ...paths, '/api/auth/sign-out': { post: {} } } };
    expect(() => withoutSessionChangingPaths(renamed)).toThrow(
      'the served spec has no /api/auth/logout',
    );
  });

  it('fails on a document without paths', () => {
    expect(() => withoutSessionChangingPaths({ openapi: '3.0.3' })).toThrow(ReportError);
  });

  it('excludes exactly the four public auth operations', () => {
    expect(SESSION_CHANGING_PATHS).toEqual([
      '/api/auth/login',
      '/api/auth/register',
      '/api/auth/refresh',
      '/api/auth/logout',
    ]);
  });
});
