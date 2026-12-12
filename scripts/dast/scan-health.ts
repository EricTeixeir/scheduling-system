import { isRecord, ReportError } from './report-gate';
import { EXPECTS_SUCCESS } from './scan-examples';

export interface Operation {
  readonly method: string;
  readonly path: string;
  readonly expectsSuccess?: boolean;
}

export interface OperationTraffic {
  readonly operation: Operation;
  readonly requests: number;
  readonly withSession: number;
  readonly successes: number;
}

export interface ScanHealth {
  readonly scannerRequests: number;
  readonly traffic: readonly OperationTraffic[];
  readonly problems: readonly string[];
}

export interface HealthExpectations {
  readonly operations?: readonly Operation[];
  readonly requireSession?: boolean;
}

interface LoggedRequest {
  readonly ip: string;
  readonly status: number;
  readonly method?: string;
  readonly path?: string;
}

const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace']);
// nginx's combined format; nginx escapes a quote inside the request line as \x22.
const COMBINED_LINE = /^(\S+) \S+ \S+ \[[^\]]*\] "([^"]*)" (\d{3}) /;
const REQUEST_LINE = /^([A-Z]+) (\S+) HTTP\/[\d.]+$/;
const SUCCESS = 200;
const REDIRECTION = 300;
const UNAUTHORIZED = 401;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;
const MAX_PATH_LENGTH = 120;

function parseLine(line: string): LoggedRequest | undefined {
  const match = COMBINED_LINE.exec(line);
  if (!match) return undefined;
  const [, ip = '', request = '', status = ''] = match;
  const [, method, target] = REQUEST_LINE.exec(request) ?? [];
  return {
    ip,
    status: Number(status),
    ...(method && target && { method: method.toLowerCase(), path: target.split('?')[0] }),
  };
}

function isMarkedToSucceed(operation: unknown): boolean {
  return (
    isRecord(operation) &&
    Object.entries(operation).some(([key, value]) => key === EXPECTS_SUCCESS && value === true)
  );
}

export function parseSpecOperations(spec: unknown): Operation[] {
  if (!isRecord(spec) || !isRecord(spec.paths)) {
    throw new ReportError('the OpenAPI document has no paths');
  }
  const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
    isRecord(item)
      ? Object.entries(item)
          .filter(([method]) => HTTP_METHODS.has(method))
          .map(([method, operation]) =>
            isMarkedToSucceed(operation)
              ? { method, path, expectsSuccess: true }
              : { method, path },
          )
      : [],
  );
  if (operations.length === 0) throw new ReportError('the OpenAPI document has no operations');
  return operations;
}

function matchesPath(specPath: string, requestPath: string): boolean {
  const specSegments = specPath.split('/');
  const requestSegments = requestPath.split('/');
  return (
    specSegments.length === requestSegments.length &&
    specSegments.every((segment, index) => {
      const requested = requestSegments.at(index) ?? '';
      return /^\{[^}]+\}$/.test(segment) ? requested !== '' : segment === requested;
    })
  );
}

function describeOperation({ method, path }: Operation): string {
  return `${method.toUpperCase()} ${path}`;
}

function trafficOf(operation: Operation, requests: readonly LoggedRequest[]): OperationTraffic {
  const matching = requests.filter(
    ({ method, path }) =>
      method === operation.method && path !== undefined && matchesPath(operation.path, path),
  );
  return {
    operation,
    requests: matching.length,
    withSession: matching.filter(({ status }) => status !== UNAUTHORIZED).length,
    successes: matching.filter(({ status }) => status >= SUCCESS && status < REDIRECTION).length,
  };
}

function listOperations(traffic: readonly OperationTraffic[]): string {
  return traffic.map(({ operation }) => describeOperation(operation)).join(', ');
}

function shortened(path: string): string {
  return path.length > MAX_PATH_LENGTH ? `${path.slice(0, MAX_PATH_LENGTH)}…` : path;
}

function describeRequest(
  { method, path }: LoggedRequest,
  operations: readonly Operation[],
): string {
  if (method === undefined || path === undefined) return '(request line not parsed)';
  const operation = operations.find(
    (candidate) => candidate.method === method && matchesPath(candidate.path, path),
  );
  return describeOperation({ method, path: operation?.path ?? shortened(path) });
}

function serverErrorsProblem(
  requests: readonly LoggedRequest[],
  operations: readonly Operation[],
): string | undefined {
  const counts = new Map<string, number>();
  for (const request of requests) {
    if (request.status < SERVER_ERROR) continue;
    const key = `${String(request.status)} ${describeRequest(request, operations)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (counts.size === 0) return undefined;
  const groups = [...counts].sort(([, a], [, b]) => b - a);
  const total = groups.reduce((sum, [, count]) => sum + count, 0);
  return [
    `the scanner got ${String(total)} server errors (5xx):`,
    ...groups.map(([key, count]) => `    ${String(count)} × ${key}`),
  ].join('\n');
}

export function checkScanHealth(
  log: string,
  scannerIp: string,
  { operations = [], requireSession = false }: HealthExpectations = {},
): ScanHealth {
  const requests = log
    .split(/\r?\n/)
    .map(parseLine)
    .filter((request): request is LoggedRequest => request?.ip === scannerIp);
  if (requests.length === 0) {
    return {
      scannerRequests: 0,
      traffic: [],
      problems: [`the web log has no request from the scanner (${scannerIp})`],
    };
  }
  const problems: string[] = [];
  const rateLimited = requests.filter(({ status }) => status === TOO_MANY_REQUESTS).length;
  if (rateLimited > 0) {
    problems.push(`the scanner got ${String(rateLimited)} responses 429 (rate limited)`);
  }
  const serverErrors = serverErrorsProblem(requests, operations);
  if (serverErrors !== undefined) problems.push(serverErrors);
  const traffic = operations.map((operation) => trafficOf(operation, requests));
  const unattacked = traffic.filter(({ requests: count }) => count === 0);
  if (unattacked.length > 0) {
    problems.push(`operations the scanner never requested: ${listOperations(unattacked)}`);
  }
  const sessionless = traffic.filter(
    ({ requests: count, withSession }) => requireSession && count > 0 && withSession === 0,
  );
  if (sessionless.length > 0) {
    problems.push(
      `operations that only got 401 (session lost or cookie not sent): ${listOperations(sessionless)}`,
    );
  }
  const unreached = traffic.filter(
    ({ operation, successes }) => operation.expectsSuccess === true && successes === 0,
  );
  if (unreached.length > 0) {
    problems.push(
      `operations whose valid example never got a 2xx (the attacks did not reach the database): ${listOperations(unreached)}`,
    );
  }
  return { scannerRequests: requests.length, traffic, problems };
}
