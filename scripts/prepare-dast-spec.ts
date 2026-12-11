import { readFileSync, writeFileSync } from 'node:fs';

import { withoutSessionChangingPaths } from './dast/authenticated-spec';

function main([servedPath, scanPath]: string[]): void {
  if (!servedPath || !scanPath) {
    throw new Error('usage: prepare-dast-spec.ts <served-openapi.json> <scan-openapi.json>');
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  const served: unknown = JSON.parse(readFileSync(servedPath, 'utf8'));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  writeFileSync(scanPath, JSON.stringify(withoutSessionChangingPaths(served), null, 2));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`prepare-dast-spec: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
