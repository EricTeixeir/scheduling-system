import { availabilityResponseSchema, clientSearchResponseSchema } from '@scheduling/shared';
import { z } from 'zod';

import { SEED_SLOT_MINUTES } from '../../apps/api/prisma/seed-schedule';
import { DEFAULT_HORIZON_DAYS } from '../../apps/api/src/domain/appointment/booking-policy';
import { addLocalDays, weekdayOf } from '../../apps/api/src/domain/time/local-date';
import { isRecord, ReportError } from './report-gate';

export const EXPECTS_SUCCESS = 'x-dast-expects-success';

export interface OperationExample {
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
}

const scanDataSchema = z.object({
  availability: z.array(availabilityResponseSchema),
  seedClient: z.object({ email: z.string(), search: clientSearchResponseSchema }).optional(),
});

type ScanData = z.output<typeof scanDataSchema>;

interface Slot {
  readonly date: string;
  readonly startsAt: string;
}

export type ScanTarget =
  | { readonly role: 'anonymous' }
  | { readonly role: 'client'; readonly live: Slot }
  | { readonly role: 'admin'; readonly live: Slot & { readonly clientId: string } };

function parseScanData(raw: unknown): ScanData {
  const parsed = scanDataSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ReportError(`invalid live scan data: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

function firstFreeSlot({ availability }: ScanData): Slot {
  for (const { date, slots } of availability) {
    const [first] = slots;
    if (first !== undefined) return { date, startsAt: first.startsAt };
  }
  throw new ReportError(`no free slot in the ${String(availability.length)} days checked`);
}

function seedClientId({ seedClient }: ScanData): string {
  if (seedClient === undefined) throw new ReportError('the live scan data has no seed client');
  const matches = seedClient.search.items.filter(({ email }) => email === seedClient.email);
  const [match] = matches;
  if (match === undefined || matches.length > 1) {
    throw new ReportError(
      `expected one client with the seed e-mail, the search found ${String(matches.length)}`,
    );
  }
  return match.id;
}

export function parseScanTarget(role: string, raw: unknown): ScanTarget {
  switch (role) {
    case 'anonymous':
      return { role };
    case 'client':
      return { role, live: firstFreeSlot(parseScanData(raw)) };
    case 'admin': {
      const data = parseScanData(raw);
      return { role, live: { ...firstFreeSlot(data), clientId: seedClientId(data) } };
    }
    default:
      throw new ReportError(`unknown scan role ${role}`);
  }
}

function booking({ startsAt }: Slot) {
  return { startsAt, notes: 'Primeira consulta', durationMinutes: SEED_SLOT_MINUTES };
}

// Blocks are only checked against bookings up to the horizon (HORIZON_DAYS, not set by the
// compose stack): one day past it, no booking can conflict and every block reaches the insert.
function blockPastTheHorizon({ date }: Slot) {
  const day = addLocalDays(date, DEFAULT_HORIZON_DAYS + 1);
  return {
    weekdays: [weekdayOf(day)],
    startTime: '09:00',
    endTime: '10:00',
    startsOn: day,
    endsOn: day,
    reason: 'Equipe em treinamento',
  };
}

export function scanExamplesFor(target: ScanTarget): OperationExample[] {
  switch (target.role) {
    case 'anonymous':
      // ZAP sends its own name, e-mail and password to register whatever the example says;
      // its first request already gets 201, so register is only marked, with no example.
      return [{ path: '/api/auth/register', body: {} }];
    case 'client':
      return [{ path: '/api/appointments', body: booking(target.live) }];
    case 'admin':
      return [
        {
          path: '/api/admin/appointments',
          body: { clientId: target.live.clientId, ...booking(target.live) },
        },
        { path: '/api/admin/blocks', body: blockPastTheHorizon(target.live) },
      ];
  }
}

function child(parent: unknown, key: string, where: string): Record<string, unknown> {
  const value = isRecord(parent) ? new Map(Object.entries(parent)).get(key) : undefined;
  if (!isRecord(value)) throw new ReportError(`the scanned spec has no ${where}`);
  return value;
}

function fillExample(operation: Record<string, unknown>, { path, body }: OperationExample): void {
  const content = child(child(operation, 'requestBody', `body in POST ${path}`), 'content', path);
  const schema = child(
    child(content, 'application/json', `JSON body in POST ${path}`),
    'schema',
    path,
  );
  const properties = child(schema, 'properties', `body properties in POST ${path}`);
  for (const [name, example] of Object.entries(body)) {
    const property = child(properties, name, `body property ${name} in POST ${path}`);
    property.example = example;
    // ZAP turns the example of a date or date-time property into a Java Date string
    // ("Fri Jan 15 00:00:00 UTC 2027"); without the format it sends the example as written.
    delete property.format;
    if (Array.isArray(example) && isRecord(property.items)) {
      property.items.example = example[0];
    }
  }
  Object.assign(operation, { [EXPECTS_SUCCESS]: true });
}

export function withScanExamples(
  spec: Record<string, unknown>,
  examples: readonly OperationExample[],
): Record<string, unknown> {
  const scanned = structuredClone(spec);
  for (const example of examples) {
    const operation = child(
      child(scanned.paths, example.path, `path ${example.path}`),
      'post',
      `POST ${example.path}`,
    );
    fillExample(operation, example);
  }
  return scanned;
}
