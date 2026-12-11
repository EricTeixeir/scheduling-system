import { z } from 'zod';

export const uuidSchema = z
  .uuid({ error: 'Identificador inválido.' })
  .meta({ example: '7d0f8a52-2f6b-4c2e-9a8e-3b1f5c6d7e8f' });
