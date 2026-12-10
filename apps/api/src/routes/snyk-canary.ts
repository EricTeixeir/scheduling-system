import { exec } from 'node:child_process';

import type { FastifyInstance } from 'fastify';

export function registerSnykCanary(app: FastifyInstance): void {
  app.get('/canary', (request, reply) => {
    const { host } = request.query as { host: string };
    exec(`ping -c 1 ${host}`, (error, stdout) => {
      void reply.send(error ? error.message : stdout);
    });
  });
}
