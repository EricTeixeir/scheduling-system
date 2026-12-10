import { readFileSync } from 'node:fs';

import {
  evaluate,
  parseAccepted,
  parseAlerts,
  RISK_NAMES,
  type Alert,
  type GateResult,
} from './dast/report-gate';

function readJson(path: string): unknown {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  return JSON.parse(readFileSync(path, 'utf8'));
}

function describe(alert: Alert): string {
  return `[${RISK_NAMES[alert.risk] ?? '?'}] ${alert.name} (plugin ${alert.pluginId}) at ${alert.firstUri}`;
}

function print(result: GateResult): void {
  console.log('ZAP alerts by risk:');
  for (const { risk, count } of result.riskCounts) console.log(`  ${risk}: ${String(count)}`);
  for (const { alert, acceptance } of result.accepted) {
    console.log(`Accepted: ${describe(alert)}: ${acceptance.reason}`);
  }
  for (const alert of result.blocking) console.error(`Blocking: ${describe(alert)}`);
}

function main([reportPath, acceptedPath, target]: string[]): boolean {
  if (!reportPath || !acceptedPath || !target) {
    throw new Error(
      'usage: check-dast-report.ts <zap-report.json> <accepted-alerts.json> <target-url>',
    );
  }
  const result = evaluate(
    parseAlerts(readJson(reportPath), target),
    parseAccepted(readJson(acceptedPath)),
  );
  print(result);
  return result.blocking.length === 0;
}

try {
  process.exitCode = main(process.argv.slice(2)) ? 0 : 1;
} catch (error) {
  console.error(`check-dast-report: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
