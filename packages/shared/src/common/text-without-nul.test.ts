import { describe, expect, it } from 'vitest';

import { clientSearchQuerySchema } from '../admin/clients';
import { adminAppointmentsQuerySchema } from '../appointments/appointments-query';
import { appointmentNotesSchema } from '../appointments/create-appointment';
import { nameSchema } from '../auth/fields';
import { createScheduleBlockSchema } from '../blocks/create-schedule-block';

const WITH_NUL = 'Ana\u0000Silva';
const BLOCK = { weekdays: [1], startTime: '12:00', endTime: '13:00', startsOn: '2027-01-15' };

describe('free text that reaches Postgres refuses U+0000', () => {
  it.each([
    ['name', () => nameSchema.safeParse(WITH_NUL)],
    ['notes', () => appointmentNotesSchema.safeParse(WITH_NUL)],
    ['block reason', () => createScheduleBlockSchema.safeParse({ ...BLOCK, reason: WITH_NUL })],
    ['client search', () => clientSearchQuerySchema.safeParse({ q: WITH_NUL })],
    ['appointment search', () => adminAppointmentsQuerySchema.safeParse({ q: WITH_NUL })],
  ])('%s', (_field, parse) => {
    expect(parse().error?.issues.map(({ message }) => message)).toEqual([
      'O texto não pode conter o caractere nulo.',
    ]);
  });

  it('still accepts the same text without it', () => {
    expect(nameSchema.parse(' Ana Silva ')).toBe('Ana Silva');
    expect(appointmentNotesSchema.parse('Trazer exames')).toBe('Trazer exames');
  });
});
