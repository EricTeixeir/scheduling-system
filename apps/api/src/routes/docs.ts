import type { FastifyPluginCallback } from 'fastify';

import { OPENAPI_PATH } from '../openapi/api-operations';
import { buildOpenApiDocument } from '../openapi/openapi-document';

export const docsRoutes: FastifyPluginCallback = (app, _options, done) => {
  const document = buildOpenApiDocument();
  app.get(OPENAPI_PATH, () => document);
  done();
};
