import { readFileSync, writeFileSync } from 'node:fs';

import { withoutSessionChangingPaths } from './dast/authenticated-spec';
import { isRecord, ReportError } from './dast/report-gate';
import { parseScanTarget, scanExamplesFor, withScanExamples } from './dast/scan-examples';

function readJson(path: string): unknown {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  return JSON.parse(readFileSync(path, 'utf8'));
}

function main([servedPath, scanPath, role, scanDataPath]: string[]): void {
  if (!servedPath || !scanPath || !role) {
    throw new Error(
      'usage: prepare-dast-spec.ts <served-openapi.json> <scan-openapi.json> anonymous|client|admin [scan-data.json]',
    );
  }
  const scanData = scanDataPath ? readJson(scanDataPath) : undefined;
  const target = parseScanTarget(role, scanData);
  const served = readJson(servedPath);
  if (!isRecord(served)) throw new ReportError('the served OpenAPI document is not an object');
  const spec = target.role === 'anonymous' ? served : withoutSessionChangingPaths(served);
  const scanned = withScanExamples(spec, scanExamplesFor(target));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  writeFileSync(scanPath, JSON.stringify(scanned, null, 2));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`prepare-dast-spec: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
