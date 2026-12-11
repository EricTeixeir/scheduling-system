import type {
  FastifyInstance,
  FastifyPluginAsync,
  FastifyRequest,
  preHandlerAsyncHookHandler,
} from 'fastify';

import { RateLimitedError } from '../../errors/app-errors';
import { currentUser, type AuthGuards } from '../../http/auth-guards';
import { IDEMPOTENT_REPLAY_HEADER, parseIdempotencyKey } from '../../http/idempotency-key';
import { parseInput } from '../../http/parse-input';
import { API_OPERATIONS } from '../../openapi/api-operations';
import type { AppointmentsService, RequestContext } from './appointments.service';

export const CREATE_REQUESTS_PER_USER_PER_MINUTE = 10;

const { createAppointment, listOwnAppointments, cancelAppointment } = API_OPERATIONS;

export interface AppointmentsRoutesOptions {
  readonly service: AppointmentsService;
  readonly guards: AuthGuards;
}

export function requestContext(request: FastifyRequest): RequestContext {
  const { id, role } = currentUser(request);
  return { actor: { id, role }, requestId: request.id };
}

export function bookingRateLimit(app: FastifyInstance): preHandlerAsyncHookHandler {
  const checkLimit = app.createRateLimit({
    max: CREATE_REQUESTS_PER_USER_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: (request) => `create-appointment|${currentUser(request).id}`,
  });
  return async (request, reply) => {
    const limit = await checkLimit(request);
    if (!limit.isAllowed && limit.isExceeded) {
      reply.header('retry-after', String(limit.ttlInSeconds));
      throw new RateLimitedError();
    }
  };
}

export const appointmentsRoutes: FastifyPluginAsync<AppointmentsRoutesOptions> = (
  app,
  { service, guards },
) => {
  app.post(
    '/',
    { preHandler: [...guards.forAccess(createAppointment.access), bookingRateLimit(app)] },
    async (request, reply) => {
      const idempotencyKey = parseIdempotencyKey(request.headers['idempotency-key']);
      const input = parseInput(createAppointment.body, request.body);
      const result = await service.create(requestContext(request), { idempotencyKey, input });
      if (result.replayed) reply.header(IDEMPOTENT_REPLAY_HEADER, 'true');
      // jsonb reorders object keys; re-parsing restores the field order, so a replay is byte-identical.
      return reply
        .code(createAppointment.status)
        .send(createAppointment.response.parse(result.body));
    },
  );

  app.get(
    '/',
    { preHandler: guards.forAccess(listOwnAppointments.access) },
    async (request, reply) => {
      const query = parseInput(listOwnAppointments.query, request.query);
      const page = await service.listOwn(currentUser(request).id, query);
      return reply.code(listOwnAppointments.status).send(listOwnAppointments.response.parse(page));
    },
  );

  app.post(
    '/:id/cancel',
    { preHandler: guards.forAccess(cancelAppointment.access) },
    async (request, reply) => {
      const { id } = parseInput(cancelAppointment.params, request.params);
      const cancelled = await service.cancel(requestContext(request), id);
      return reply.code(cancelAppointment.status).send(cancelAppointment.response.parse(cancelled));
    },
  );

  return Promise.resolve();
};
