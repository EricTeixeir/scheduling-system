import type { FastifyPluginAsync } from 'fastify';

import { currentUser, type AuthGuards } from '../../http/auth-guards';
import { IDEMPOTENT_REPLAY_HEADER, parseIdempotencyKey } from '../../http/idempotency-key';
import { parseInput } from '../../http/parse-input';
import { API_OPERATIONS } from '../../openapi/api-operations';
import { bookingRateLimit, requestContext } from '../appointments/appointments.routes';
import type { AdminAppointmentsService } from './admin-appointments.service';

const {
  adminCreateAppointment,
  adminSummary,
  adminListAppointments,
  adminUpdateStatus,
  adminAppointmentHistory,
  adminSearchClients,
} = API_OPERATIONS;

export interface AdminAppointmentsRoutesOptions {
  readonly service: AdminAppointmentsService;
  readonly guards: AuthGuards;
}

export const adminAppointmentsRoutes: FastifyPluginAsync<AdminAppointmentsRoutesOptions> = (
  app,
  { service, guards },
) => {
  app.post(
    '/',
    { preHandler: [...guards.forAccess(adminCreateAppointment.access), bookingRateLimit(app)] },
    async (request, reply) => {
      const idempotencyKey = parseIdempotencyKey(request.headers['idempotency-key']);
      const input = parseInput(adminCreateAppointment.body, request.body);
      const result = await service.create(requestContext(request), { idempotencyKey, input });
      if (result.replayed) reply.header(IDEMPOTENT_REPLAY_HEADER, 'true');
      return reply
        .code(adminCreateAppointment.status)
        .send(adminCreateAppointment.response.parse(result.body));
    },
  );

  app.get(
    '/summary',
    { preHandler: guards.forAccess(adminSummary.access) },
    async (_request, reply) =>
      reply.code(adminSummary.status).send(adminSummary.response.parse(await service.summary())),
  );

  app.get(
    '/',
    { preHandler: guards.forAccess(adminListAppointments.access) },
    async (request, reply) => {
      const query = parseInput(adminListAppointments.query, request.query);
      const page = await service.list(query);
      return reply
        .code(adminListAppointments.status)
        .send(adminListAppointments.response.parse(page));
    },
  );

  app.post(
    '/:id/status',
    { preHandler: guards.forAccess(adminUpdateStatus.access) },
    async (request, reply) => {
      const { id } = parseInput(adminUpdateStatus.params, request.params);
      const { status } = parseInput(adminUpdateStatus.body, request.body);
      const { id: actorId, role } = currentUser(request);
      const updated = await service.updateStatus(
        { actor: { id: actorId, role }, requestId: request.id },
        id,
        status,
      );
      return reply.code(adminUpdateStatus.status).send(adminUpdateStatus.response.parse(updated));
    },
  );

  app.get(
    '/:id/history',
    { preHandler: guards.forAccess(adminAppointmentHistory.access) },
    async (request, reply) => {
      const { id } = parseInput(adminAppointmentHistory.params, request.params);
      const history = await service.history(id);
      return reply
        .code(adminAppointmentHistory.status)
        .send(adminAppointmentHistory.response.parse(history));
    },
  );

  return Promise.resolve();
};

export const adminClientsRoutes: FastifyPluginAsync<AdminAppointmentsRoutesOptions> = (
  app,
  { service, guards },
) => {
  app.get(
    '/',
    { preHandler: guards.forAccess(adminSearchClients.access) },
    async (request, reply) => {
      const { q } = parseInput(adminSearchClients.query, request.query);
      const clients = await service.searchClients(q);
      return reply.code(adminSearchClients.status).send(adminSearchClients.response.parse(clients));
    },
  );

  return Promise.resolve();
};
