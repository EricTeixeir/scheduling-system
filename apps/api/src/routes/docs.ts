import type { FastifyPluginCallback } from 'fastify';

import { API_OPERATIONS } from '../openapi/api-operations';
import { buildOpenApiDocument } from '../openapi/openapi-document';

const { openApiDocument } = API_OPERATIONS;

export const docsRoutes: FastifyPluginCallback = (app, _options, done) => {
  const document = buildOpenApiDocument();
  app.get(openApiDocument.path, (_request, reply) =>
    reply.code(openApiDocument.status).send(document),
  );
  done();
};
