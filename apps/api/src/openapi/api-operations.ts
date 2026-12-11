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

import type { Access } from '../http/auth-guards';

export const OPENAPI_PATH = '/api/docs/openapi.json';
export const ADMIN_PATH_PREFIX = '/api/admin';

export type HttpMethod = 'get' | 'post' | 'delete';

export interface ApiOperation {
  readonly method: HttpMethod;
  readonly path: string;
  readonly access: Access;
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  readonly body?: z.ZodType;
  readonly idempotencyKey?: true;
  readonly status: 200 | 201 | 204;
  readonly response?: z.ZodType;
}

export const API_OPERATIONS = {
  openApiDocument: { method: 'get', path: OPENAPI_PATH, access: 'public', status: 200 },
  health: { method: 'get', path: '/api/health', access: 'public', status: 200 },
  healthReady: { method: 'get', path: '/api/health/ready', access: 'public', status: 200 },
  register: {
    method: 'post',
    path: '/api/auth/register',
    access: 'public',
    body: registerSchema,
    status: 201,
    response: userSchema,
  },
  login: {
    method: 'post',
    path: '/api/auth/login',
    access: 'public',
    body: loginSchema,
    status: 200,
    response: userSchema,
  },
  refresh: { method: 'post', path: '/api/auth/refresh', access: 'public', status: 204 },
  logout: { method: 'post', path: '/api/auth/logout', access: 'public', status: 204 },
  me: { method: 'get', path: '/api/auth/me', access: 'any', status: 200, response: userSchema },
  availability: {
    method: 'get',
    path: '/api/availability',
    access: 'any',
    query: availabilityQuerySchema,
    status: 200,
    response: availabilityResponseSchema,
  },
  createAppointment: {
    method: 'post',
    path: '/api/appointments',
    access: 'CLIENT',
    body: createAppointmentSchema,
    idempotencyKey: true,
    status: 201,
    response: appointmentSchema,
  },
  listOwnAppointments: {
    method: 'get',
    path: '/api/appointments',
    access: 'CLIENT',
    query: clientAppointmentsQuerySchema,
    status: 200,
    response: paginatedSchema(appointmentSchema),
  },
  cancelAppointment: {
    method: 'post',
    path: '/api/appointments/:id/cancel',
    access: 'CLIENT',
    params: idParamsSchema,
    status: 200,
    response: appointmentSchema,
  },
  adminCreateAppointment: {
    method: 'post',
    path: '/api/admin/appointments',
    access: 'ADMIN',
    body: adminCreateAppointmentSchema,
    idempotencyKey: true,
    status: 201,
    response: adminAppointmentSchema,
  },
  adminSummary: {
    method: 'get',
    path: '/api/admin/appointments/summary',
    access: 'ADMIN',
    status: 200,
    response: adminSummarySchema,
  },
  adminListAppointments: {
    method: 'get',
    path: '/api/admin/appointments',
    access: 'ADMIN',
    query: adminAppointmentsQuerySchema,
    status: 200,
    response: paginatedSchema(adminAppointmentSchema),
  },
  adminUpdateStatus: {
    method: 'post',
    path: '/api/admin/appointments/:id/status',
    access: 'ADMIN',
    params: idParamsSchema,
    body: updateAppointmentStatusSchema,
    status: 200,
    response: adminAppointmentSchema,
  },
  adminAppointmentHistory: {
    method: 'get',
    path: '/api/admin/appointments/:id/history',
    access: 'ADMIN',
    params: idParamsSchema,
    status: 200,
    response: appointmentHistorySchema,
  },
  adminSearchClients: {
    method: 'get',
    path: '/api/admin/clients',
    access: 'ADMIN',
    query: clientSearchQuerySchema,
    status: 200,
    response: clientSearchResponseSchema,
  },
  listScheduleBlocks: {
    method: 'get',
    path: '/api/admin/blocks',
    access: 'ADMIN',
    status: 200,
    response: scheduleBlockListSchema,
  },
  createScheduleBlock: {
    method: 'post',
    path: '/api/admin/blocks',
    access: 'ADMIN',
    body: createScheduleBlockSchema,
    status: 201,
    response: scheduleBlockSchema,
  },
  deleteScheduleBlock: {
    method: 'delete',
    path: '/api/admin/blocks/:id',
    access: 'ADMIN',
    params: idParamsSchema,
    status: 204,
  },
} satisfies Record<string, ApiOperation>;
