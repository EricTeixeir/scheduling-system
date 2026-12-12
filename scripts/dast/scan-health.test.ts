import { describe, expect, it } from 'vitest';

import { ReportError } from './report-gate';
import { EXPECTS_SUCCESS } from './scan-examples';
import { checkScanHealth, parseSpecOperations } from './scan-health';

const SCANNER = '172.31.250.10';

function logLine(ip: string, request: string, status: number): string {
  return `${ip} - - [11/Dec/2026:00:16:26 +0000] "${request}" ${String(status)} 15 "-" "ZAP"`;
}

const SPEC = {
  openapi: '3.0.3',
  paths: {
    '/api/health': { get: {} },
    '/api/appointments/{id}/cancel': { parameters: [], post: {} },
  },
};

const ATTACKED_LOG = [
  'banner line that is not an access log',
  logLine(SCANNER, 'GET /api/health?probe=1 HTTP/1.1', 200),
  logLine(SCANNER, 'POST /api/appointments/id/cancel HTTP/1.1', 401),
].join('\n');

describe('parseSpecOperations', () => {
  it('lists each method of each path, ignoring non-operation keys', () => {
    expect(parseSpecOperations(SPEC)).toEqual([
      { method: 'get', path: '/api/health' },
      { method: 'post', path: '/api/appointments/{id}/cancel' },
    ]);
  });

  it('keeps the mark of the operations whose examples are expected to succeed', () => {
    const spec = { paths: { '/api/admin/blocks': { get: {}, post: { [EXPECTS_SUCCESS]: true } } } };
    expect(parseSpecOperations(spec)).toEqual([
      { method: 'get', path: '/api/admin/blocks' },
      { method: 'post', path: '/api/admin/blocks', expectsSuccess: true },
    ]);
  });

  it('fails when the document has no operations', () => {
    expect(() => parseSpecOperations({ paths: {} })).toThrow(ReportError);
    expect(() => parseSpecOperations('not a spec')).toThrow(ReportError);
  });
});

describe('checkScanHealth', () => {
  it('passes when every operation got a request and nothing was rate limited', () => {
    expect(
      checkScanHealth(ATTACKED_LOG, SCANNER, { operations: parseSpecOperations(SPEC) }),
    ).toEqual({
      scannerRequests: 2,
      traffic: [
        {
          operation: { method: 'get', path: '/api/health' },
          requests: 1,
          withSession: 1,
          successes: 1,
        },
        {
          operation: { method: 'post', path: '/api/appointments/{id}/cancel' },
          requests: 1,
          withSession: 0,
          successes: 0,
        },
      ],
      problems: [],
    });
  });

  it('fails closed on an empty log or one without the scanner', () => {
    expect(checkScanHealth('', SCANNER).problems).toEqual([
      `the web log has no request from the scanner (${SCANNER})`,
    ]);
    const otherClient = logLine('127.0.0.1', 'GET /api/health HTTP/1.1', 200);
    expect(checkScanHealth(otherClient, SCANNER).scannerRequests).toBe(0);
  });

  it('counts only the 429 responses sent to the scanner', () => {
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'GET /api/health HTTP/1.1', 429),
      logLine(SCANNER, 'GET /api/health HTTP/1.1', 429),
      logLine('172.31.250.20', 'GET /api/health HTTP/1.1', 429),
    ].join('\n');
    expect(checkScanHealth(log, SCANNER).problems).toEqual([
      'the scanner got 2 responses 429 (rate limited)',
    ]);
  });

  it('lists each 5xx the scanner caused, with method, path and status', () => {
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'GET /api/admin/clients?q=%00 HTTP/1.1', 500),
      logLine(SCANNER, 'GET /api/health HTTP/1.1', 503),
    ].join('\n');
    expect(checkScanHealth(log, SCANNER).problems).toEqual([
      [
        'the scanner got 2 server errors (5xx):',
        '    1 × 500 GET /api/admin/clients',
        '    1 × 503 GET /api/health',
      ].join('\n'),
    ]);
  });

  it('does not count 4xx, or 5xx sent to other clients, as server errors', () => {
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'POST /api/appointments HTTP/1.1', 400),
      logLine(SCANNER, 'GET /api/missing HTTP/1.1', 404),
      logLine(SCANNER, 'POST /api/appointments HTTP/1.1', 422),
      logLine('127.0.0.1', 'GET /api/health/ready HTTP/1.1', 503),
    ].join('\n');
    expect(checkScanHealth(log, SCANNER).problems).toEqual([]);
  });

  it('groups the 5xx of one spec operation, most frequent first, keeping statuses apart', () => {
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'GET /api/health HTTP/1.1', 502),
      logLine(SCANNER, 'POST /api/appointments/1/cancel HTTP/1.1', 500),
      logLine(SCANNER, 'POST /api/appointments/2/cancel HTTP/1.1', 500),
      logLine(SCANNER, 'POST /api/appointments/%27/cancel HTTP/1.1', 500),
    ].join('\n');
    expect(
      checkScanHealth(log, SCANNER, { operations: parseSpecOperations(SPEC) }).problems,
    ).toEqual([
      [
        'the scanner got 4 server errors (5xx):',
        '    3 × 500 POST /api/appointments/{id}/cancel',
        '    1 × 502 GET /api/health',
      ].join('\n'),
    ]);
  });

  it('without a matching operation, shows the raw path cut to 120 characters', () => {
    const longPath = `/api/${'a'.repeat(200)}`;
    const log = [
      logLine(SCANNER, `GET ${longPath} HTTP/1.1`, 500),
      logLine(SCANNER, 'garbage', 500),
    ].join('\n');
    expect(checkScanHealth(log, SCANNER).problems).toEqual([
      [
        'the scanner got 2 server errors (5xx):',
        `    1 × 500 GET ${longPath.slice(0, 120)}…`,
        '    1 × 500 (request line not parsed)',
      ].join('\n'),
    ]);
  });

  it('names an operation expected to succeed that never got a 2xx', () => {
    const blocks = { method: 'post', path: '/api/admin/blocks', expectsSuccess: true };
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'POST /api/admin/blocks HTTP/1.1', 422),
      logLine(SCANNER, 'POST /api/admin/blocks HTTP/1.1', 409),
    ].join('\n');
    expect(checkScanHealth(log, SCANNER, { operations: [blocks] }).problems).toEqual([
      'operations whose valid example never got a 2xx (the attacks did not reach the database): POST /api/admin/blocks',
    ]);
  });

  it('accepts an operation expected to succeed once one request got a 2xx', () => {
    const blocks = { method: 'post', path: '/api/admin/blocks', expectsSuccess: true };
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'POST /api/admin/blocks HTTP/1.1', 201),
      logLine(SCANNER, 'POST /api/admin/blocks HTTP/1.1', 422),
    ].join('\n');
    const health = checkScanHealth(log, SCANNER, { operations: [blocks] });
    expect(health.problems).toEqual([]);
    expect(health.traffic).toEqual([
      { operation: blocks, requests: 2, withSession: 2, successes: 1 },
    ]);
  });

  it('names an operation in the spec the scanner never requested', () => {
    const spec = { paths: { ...SPEC.paths, '/api/fictitious/{id}': { delete: {} } } };
    expect(
      checkScanHealth(ATTACKED_LOG, SCANNER, { operations: parseSpecOperations(spec) }).problems,
    ).toEqual(['operations the scanner never requested: DELETE /api/fictitious/{id}']);
  });

  it('matches the method and every literal segment of the path', () => {
    const log = [
      logLine(SCANNER, 'GET /api/appointments/id/cancel HTTP/1.1', 404),
      logLine(SCANNER, 'POST /api/appointments/id/cancel/extra HTTP/1.1', 404),
      logLine(SCANNER, 'POST /api/appointments//cancel HTTP/1.1', 404),
      logLine(SCANNER, 'garbage', 400),
    ].join('\n');
    const cancel = [{ method: 'post', path: '/api/appointments/{id}/cancel' }];
    expect(checkScanHealth(log, SCANNER, { operations: cancel }).problems).toEqual([
      'operations the scanner never requested: POST /api/appointments/{id}/cancel',
    ]);
  });

  it('with a required session, names the operations that only got 401', () => {
    const log = [
      ATTACKED_LOG,
      logLine(SCANNER, 'POST /api/appointments/id/cancel HTTP/1.1', 401),
    ].join('\n');
    const health = checkScanHealth(log, SCANNER, {
      operations: parseSpecOperations(SPEC),
      requireSession: true,
    });
    expect(health.problems).toEqual([
      'operations that only got 401 (session lost or cookie not sent): POST /api/appointments/{id}/cancel',
    ]);
  });

  it('with a required session, accepts an operation with at least one response other than 401', () => {
    const log = [ATTACKED_LOG, logLine(SCANNER, 'POST /api/appointments/id/cancel HTTP/1.1', 403)];
    const health = checkScanHealth(log.join('\n'), SCANNER, {
      operations: parseSpecOperations(SPEC),
      requireSession: true,
    });
    expect(health.problems).toEqual([]);
  });
});
