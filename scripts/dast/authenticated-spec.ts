import { isRecord, ReportError } from './report-gate';

// Already attacked by the scan without a session. Inside an authenticated scan, logout would
// revoke the session, refresh would rotate the token and login could lock the scan account.
export const SESSION_CHANGING_PATHS: readonly string[] = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
];

export function withoutSessionChangingPaths(spec: unknown): Record<string, unknown> {
  if (!isRecord(spec) || !isRecord(spec.paths)) {
    throw new ReportError('the OpenAPI document has no paths');
  }
  const servedPaths = spec.paths;
  const missing = SESSION_CHANGING_PATHS.filter((path) => !Object.hasOwn(servedPaths, path));
  if (missing.length > 0) {
    throw new ReportError(
      `the served spec has no ${missing.join(', ')}; update SESSION_CHANGING_PATHS`,
    );
  }
  const paths = Object.entries(servedPaths).filter(
    ([path]) => !SESSION_CHANGING_PATHS.includes(path),
  );
  return { ...spec, paths: Object.fromEntries(paths) };
}
