import type { FastifyPluginAsync } from 'fastify';

import type { AuthGuards } from '../../http/auth-guards';
import { parseInput } from '../../http/parse-input';
import { API_OPERATIONS } from '../../openapi/api-operations';
import type { AvailabilityService } from './availability.service';

const { availability } = API_OPERATIONS;

export interface AvailabilityRoutesOptions {
  readonly service: AvailabilityService;
  readonly guards: AuthGuards;
}

export const availabilityRoutes: FastifyPluginAsync<AvailabilityRoutesOptions> = (
  app,
  { service, guards },
) => {
  app.get('/', { preHandler: guards.forAccess(availability.access) }, async (request, reply) => {
    const { date } = parseInput(availability.query, request.query);
    const slots = await service.listSlots(date);
    return reply.code(availability.status).send(availability.response.parse(slots));
  });

  return Promise.resolve();
};
