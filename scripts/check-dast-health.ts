import { readFileSync } from 'node:fs';

import { checkScanHealth, parseSpecOperations } from './dast/scan-health';

function readText(path: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  return readFileSync(path, 'utf8');
}

function main([logPath, scannerIp, specPath, session]: string[]): boolean {
  if (!logPath || !scannerIp || (session !== undefined && session !== 'session')) {
    throw new Error(
      'usage: check-dast-health.ts <nginx.log> <scanner-ip> [openapi.json [session]]',
    );
  }
  const operations = specPath ? parseSpecOperations(JSON.parse(readText(specPath)) as unknown) : [];
  const { scannerRequests, traffic, problems } = checkScanHealth(readText(logPath), scannerIp, {
    operations,
    requireSession: session === 'session',
  });
  console.log(`Scanner requests seen by the web server: ${String(scannerRequests)}`);
  if (specPath) console.log(`Operations in the spec given to ZAP: ${String(operations.length)}`);
  for (const { operation, requests, withSession, successes } of traffic) {
    console.log(
      `  ${operation.method.toUpperCase()} ${operation.path}: ${String(requests)} requests, ${String(withSession)} not 401, ${String(successes)} 2xx`,
    );
  }
  for (const problem of problems) console.error(`Unhealthy scan: ${problem}`);
  return problems.length === 0;
}

try {
  process.exitCode = main(process.argv.slice(2)) ? 0 : 1;
} catch (error) {
  console.error(`check-dast-health: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
