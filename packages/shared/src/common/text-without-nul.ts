import { z } from 'zod';

// Postgres text columns and parameters cannot hold U+0000 (SQLSTATE 22021/22P05), so a NUL that
// passed validation would only fail at the database as a 500.
export function textWithoutNul(error: string) {
  return z.string({ error }).refine((text) => !text.includes('\u0000'), {
    error: 'O texto não pode conter o caractere nulo.',
  });
}
