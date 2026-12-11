import { ReportError } from './report-gate';

export interface Operation {
  readonly method: string;
  readonly path: string;
}

export interface ScanHealth {
  readonly scannerRequests: number;
  readonly problems: readonly string[];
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
const TOO_MANY_REQUESTS = 429;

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSpecOperations(spec: unknown): Operation[] {
  if (!isRecord(spec) || !isRecord(spec.paths)) {
    throw new ReportError('the OpenAPI document has no paths');
  }
  const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
    isRecord(item)
      ? Object.keys(item)
          .filter((method) => HTTP_METHODS.has(method))
          .map((method) => ({ method, path }))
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

export function checkScanHealth(
  log: string,
  scannerIp: string,
  operations?: readonly Operation[],
): ScanHealth {
  const requests = log
    .split(/\r?\n/)
    .map(parseLine)
    .filter((request): request is LoggedRequest => request?.ip === scannerIp);
  if (requests.length === 0) {
    return {
      scannerRequests: 0,
      problems: [`the web log has no request from the scanner (${scannerIp})`],
    };
  }
  const problems: string[] = [];
  const rateLimited = requests.filter(({ status }) => status === TOO_MANY_REQUESTS).length;
  if (rateLimited > 0) {
    problems.push(`the scanner got ${String(rateLimited)} responses 429 (rate limited)`);
  }
  const unattacked = (operations ?? []).filter(
    (operation) =>
      !requests.some(
        ({ method, path }) =>
          method === operation.method && path !== undefined && matchesPath(operation.path, path),
      ),
  );
  if (unattacked.length > 0) {
    problems.push(
      `operations the scanner never requested: ${unattacked.map(describeOperation).join(', ')}`,
    );
  }
  return { scannerRequests: requests.length, problems };
}
