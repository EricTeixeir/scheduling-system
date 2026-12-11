import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import { currentUser, type AuthGuards } from '../../http/auth-guards';
import { parseInput } from '../../http/parse-input';
import { API_OPERATIONS } from '../../openapi/api-operations';
import type { RequestContext } from '../appointments/appointments.service';
import type { ScheduleBlocksService } from './schedule-blocks.service';

const { listScheduleBlocks, createScheduleBlock, deleteScheduleBlock } = API_OPERATIONS;

export interface ScheduleBlocksRoutesOptions {
  readonly service: ScheduleBlocksService;
  readonly guards: AuthGuards;
}

function requestContext(request: FastifyRequest): RequestContext {
  const { id, role } = currentUser(request);
  return { actor: { id, role }, requestId: request.id };
}

export const scheduleBlocksRoutes: FastifyPluginAsync<ScheduleBlocksRoutesOptions> = (
  app,
  { service, guards },
) => {
  app.get(
    '/',
    { preHandler: guards.forAccess(listScheduleBlocks.access) },
    async (_request, reply) => {
      const items = await service.list();
      return reply
        .code(listScheduleBlocks.status)
        .send(listScheduleBlocks.response.parse({ items }));
    },
  );

  app.post(
    '/',
    { preHandler: guards.forAccess(createScheduleBlock.access) },
    async (request, reply) => {
      const input = parseInput(createScheduleBlock.body, request.body);
      const block = await service.create(requestContext(request), input);
      return reply.code(createScheduleBlock.status).send(createScheduleBlock.response.parse(block));
    },
  );

  app.delete(
    '/:id',
    { preHandler: guards.forAccess(deleteScheduleBlock.access) },
    async (request, reply) => {
      const { id } = parseInput(deleteScheduleBlock.params, request.params);
      await service.removeIfExists(requestContext(request), id);
      return reply.code(deleteScheduleBlock.status).send();
    },
  );

  return Promise.resolve();
};
