import {
  adminAppointmentSchema,
  adminAppointmentsQuerySchema,
  adminCreateAppointmentSchema,
  adminSummarySchema,
  appointmentHistorySchema,
  appointmentSchema,
  availabilityQuerySchema,
  availabilityResponseSchema,
  clientAppointmentsQuerySchema,
  clientSearchQuerySchema,
  clientSearchResponseSchema,
  createAppointmentSchema,
  createScheduleBlockSchema,
  idParamsSchema,
  loginSchema,
  paginatedSchema,
  registerSchema,
  scheduleBlockListSchema,
  scheduleBlockSchema,
  updateAppointmentStatusSchema,
  userSchema,
} from '@scheduling/shared';
import type { z } from 'zod';

export const OPENAPI_PATH = '/api/docs/openapi.json';

export type HttpMethod = 'get' | 'post' | 'delete';

export interface ApiOperation {
  readonly method: HttpMethod;
  readonly path: string;
  readonly access: 'public' | 'session';
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  readonly body?: z.ZodType;
  readonly idempotencyKey?: true;
  readonly status: 200 | 201 | 204;
  readonly response?: z.ZodType;
}

export const API_OPERATIONS: readonly ApiOperation[] = [
  { method: 'get', path: OPENAPI_PATH, access: 'public', status: 200 },
  { method: 'get', path: '/api/health', access: 'public', status: 200 },
  { method: 'get', path: '/api/health/ready', access: 'public', status: 200 },
  {
    method: 'post',
    path: '/api/auth/register',
    access: 'public',
    body: registerSchema,
    status: 201,
    response: userSchema,
  },
  {
    method: 'post',
    path: '/api/auth/login',
    access: 'public',
    body: loginSchema,
    status: 200,
    response: userSchema,
  },
  { method: 'post', path: '/api/auth/refresh', access: 'public', status: 204 },
  { method: 'post', path: '/api/auth/logout', access: 'public', status: 204 },
  { method: 'get', path: '/api/auth/me', access: 'session', status: 200, response: userSchema },
  {
    method: 'get',
    path: '/api/availability',
    access: 'session',
    query: availabilityQuerySchema,
    status: 200,
    response: availabilityResponseSchema,
  },
  {
    method: 'post',
    path: '/api/appointments',
    access: 'session',
    body: createAppointmentSchema,
    idempotencyKey: true,
    status: 201,
    response: appointmentSchema,
  },
  {
    method: 'get',
    path: '/api/appointments',
    access: 'session',
    query: clientAppointmentsQuerySchema,
    status: 200,
    response: paginatedSchema(appointmentSchema),
  },
  {
    method: 'post',
    path: '/api/appointments/:id/cancel',
    access: 'session',
    params: idParamsSchema,
    status: 200,
    response: appointmentSchema,
  },
  {
    method: 'post',
    path: '/api/admin/appointments',
    access: 'session',
    body: adminCreateAppointmentSchema,
    idempotencyKey: true,
    status: 201,
    response: adminAppointmentSchema,
  },
  {
    method: 'get',
    path: '/api/admin/appointments/summary',
    access: 'session',
    status: 200,
    response: adminSummarySchema,
  },
  {
    method: 'get',
    path: '/api/admin/appointments',
    access: 'session',
    query: adminAppointmentsQuerySchema,
    status: 200,
    response: paginatedSchema(adminAppointmentSchema),
  },
  {
    method: 'post',
    path: '/api/admin/appointments/:id/status',
    access: 'session',
    params: idParamsSchema,
    body: updateAppointmentStatusSchema,
    status: 200,
    response: adminAppointmentSchema,
  },
  {
    method: 'get',
    path: '/api/admin/appointments/:id/history',
    access: 'session',
    params: idParamsSchema,
    status: 200,
    response: appointmentHistorySchema,
  },
  {
    method: 'get',
    path: '/api/admin/clients',
    access: 'session',
    query: clientSearchQuerySchema,
    status: 200,
    response: clientSearchResponseSchema,
  },
  {
    method: 'get',
    path: '/api/admin/blocks',
    access: 'session',
    status: 200,
    response: scheduleBlockListSchema,
  },
  {
    method: 'post',
    path: '/api/admin/blocks',
    access: 'session',
    body: createScheduleBlockSchema,
    status: 201,
    response: scheduleBlockSchema,
  },
  {
    method: 'delete',
    path: '/api/admin/blocks/:id',
    access: 'session',
    params: idParamsSchema,
    status: 204,
  },
];
