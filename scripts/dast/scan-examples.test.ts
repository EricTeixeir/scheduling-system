import { describe, expect, it } from 'vitest';

import { ReportError } from './report-gate';
import {
  EXPECTS_SUCCESS,
  parseScanTarget,
  scanExamplesFor,
  withScanExamples,
  type OperationExample,
} from './scan-examples';

const LIVE = { date: '2026-12-15', startsAt: '2026-12-15T12:00:00.000Z' };
const CLIENT_ID = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c';

function bodyOf(examples: readonly OperationExample[], path: string) {
  return examples.find((example) => example.path === path)?.body;
}

describe('scanExamplesFor', () => {
  it('marks register for the anonymous scan without giving it an example', () => {
    expect(scanExamplesFor({ role: 'anonymous' })).toEqual([
      { path: '/api/auth/register', body: {} },
    ]);
  });

  it('gives the client a booking on the free slot, one slot long', () => {
    expect(scanExamplesFor({ role: 'client', live: LIVE })).toEqual([
      {
        path: '/api/appointments',
        body: { startsAt: LIVE.startsAt, notes: 'Primeira consulta', durationMinutes: 30 },
      },
    ]);
  });

  it('gives the admin a booking for the seed client and a block past the booking horizon', () => {
    const examples = scanExamplesFor({ role: 'admin', live: { ...LIVE, clientId: CLIENT_ID } });
    expect(bodyOf(examples, '/api/admin/appointments')).toEqual({
      clientId: CLIENT_ID,
      startsAt: LIVE.startsAt,
      notes: 'Primeira consulta',
      durationMinutes: 30,
    });
    expect(bodyOf(examples, '/api/admin/blocks')).toEqual({
      weekdays: [2],
      startTime: '09:00',
      endTime: '10:00',
      startsOn: '2027-03-16',
      endsOn: '2027-03-16',
      reason: 'Equipe em treinamento',
    });
  });
});

const SEED_EMAIL = 'cliente@example.com';
const CLOSED_DAY = { date: '2026-12-14', timeZone: 'America/Sao_Paulo', slots: [] };
const OPEN_DAY = {
  date: LIVE.date,
  timeZone: 'America/Sao_Paulo',
  slots: [
    { startsAt: LIVE.startsAt, endsAt: '2026-12-15T12:30:00.000Z' },
    { startsAt: '2026-12-15T12:30:00.000Z', endsAt: '2026-12-15T13:00:00.000Z' },
  ],
};
const SEED_CLIENT = {
  email: SEED_EMAIL,
  search: {
    items: [
      { id: '9c1d5e6f-7a8b-4c2a-9d4e-1f2a3b4c5d6e', name: 'Outra', email: `x${SEED_EMAIL}` },
      { id: CLIENT_ID, name: 'Cliente', email: SEED_EMAIL },
    ],
  },
};

describe('parseScanTarget', () => {
  it('needs no live data for the anonymous scan', () => {
    expect(parseScanTarget('anonymous', undefined)).toEqual({ role: 'anonymous' });
  });

  it('takes the first free slot of the first day that has one', () => {
    expect(parseScanTarget('client', { availability: [CLOSED_DAY, OPEN_DAY] })).toEqual({
      role: 'client',
      live: LIVE,
    });
  });

  it('gives the admin the client whose e-mail is exactly the seed one', () => {
    const raw = { availability: [OPEN_DAY], seedClient: SEED_CLIENT };
    expect(parseScanTarget('admin', raw)).toEqual({
      role: 'admin',
      live: { ...LIVE, clientId: CLIENT_ID },
    });
  });

  it.each<[string, string, unknown]>([
    ['an unknown role', 'root', { availability: [OPEN_DAY] }],
    ['a client without live data', 'client', undefined],
    ['days without a free slot', 'client', { availability: [CLOSED_DAY] }],
    ['an availability that is not one', 'client', { availability: [{ slots: 'none' }] }],
    ['an admin without the seed client search', 'admin', { availability: [OPEN_DAY] }],
    [
      'a search without the seed client',
      'admin',
      {
        availability: [OPEN_DAY],
        seedClient: { email: SEED_EMAIL, search: { items: SEED_CLIENT.search.items.slice(0, 1) } },
      },
    ],
  ])('refuses %s', (_label, role, raw) => {
    expect(() => parseScanTarget(role, raw)).toThrow(ReportError);
  });
});

function servedSpec() {
  return {
    openapi: '3.0.3',
    paths: {
      '/api/admin/blocks': {
        get: {},
        post: {
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    weekdays: { type: 'array', items: { type: 'integer' } },
                    startsOn: { type: 'string', format: 'date', pattern: '^\\d{4}$' },
                    reason: { type: 'string', maxLength: 200 },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

describe('withScanExamples', () => {
  const blocks: OperationExample = {
    path: '/api/admin/blocks',
    body: { weekdays: [2], startsOn: '2027-03-16' },
  };

  it('sets each example, drops its format and marks the operation as expected to succeed', () => {
    const { paths } = withScanExamples(servedSpec(), [blocks]);
    expect(paths).toHaveProperty(['/api/admin/blocks'], {
      get: {},
      post: {
        [EXPECTS_SUCCESS]: true,
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  weekdays: { type: 'array', items: { type: 'integer', example: 2 }, example: [2] },
                  startsOn: { type: 'string', pattern: '^\\d{4}$', example: '2027-03-16' },
                  reason: { type: 'string', maxLength: 200 },
                },
              },
            },
          },
        },
      },
    });
  });

  it('with an empty example, only marks the operation and leaves its body to ZAP', () => {
    const { paths } = withScanExamples(servedSpec(), [{ path: '/api/admin/blocks', body: {} }]);
    const served = servedSpec().paths['/api/admin/blocks'];
    expect(paths).toHaveProperty(['/api/admin/blocks'], {
      ...served,
      post: { ...served.post, [EXPECTS_SUCCESS]: true },
    });
  });

  it('leaves the served spec untouched', () => {
    const served = servedSpec();
    withScanExamples(served, [blocks]);
    expect(served).toEqual(servedSpec());
  });

  it.each<[string, OperationExample]>([
    ['an operation', { path: '/api/admin/holidays', body: { startsOn: '2027-03-16' } }],
    ['a body property', { path: '/api/admin/blocks', body: { endsOn: '2027-03-16' } }],
  ])('fails when the spec no longer has %s it fills', (_label, example) => {
    expect(() => withScanExamples(servedSpec(), [example])).toThrow(ReportError);
  });
});
