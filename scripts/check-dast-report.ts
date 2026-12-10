import { readFileSync } from 'node:fs';

const BLOCKING_RISK = 2;
const RISK_NAMES = ['Informational', 'Low', 'Medium', 'High'];

interface Alert {
  readonly pluginId: string;
  readonly name: string;
  readonly risk: number;
  readonly firstUri: string;
}

interface AcceptedAlert {
  readonly pluginId: string;
  readonly reason: string;
}

function fail(message: string): never {
  throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown, what: string): unknown[] {
  return Array.isArray(value) ? value : fail(`${what} must be a list`);
}

function asText(value: unknown, what: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fail(`${what} must be a text`);
}

function readJson(path: string): unknown {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from check-dast.sh, not from a client.
  return JSON.parse(readFileSync(path, 'utf8'));
}

function toAlert(raw: unknown): Alert {
  if (!isRecord(raw)) fail('ZAP alert must be an object');
  const risk = Number(asText(raw.riskcode, 'alert riskcode'));
  if (!Number.isInteger(risk) || risk < 0 || risk >= RISK_NAMES.length) {
    fail(`unknown ZAP riskcode ${String(raw.riskcode)}`);
  }
  const [firstInstance] = asArray(raw.instances, 'alert instances');
  return {
    pluginId: asText(raw.pluginid, 'alert pluginid'),
    name: asText(raw.alert, 'alert name'),
    risk,
    firstUri:
      isRecord(firstInstance) && typeof firstInstance.uri === 'string' ? firstInstance.uri : '-',
  };
}

function readAlerts(reportPath: string, target: string): Alert[] {
  const report = readJson(reportPath);
  if (!isRecord(report)) fail('ZAP report must be an object');
  const sites = asArray(report.site, 'report site').filter(isRecord);
  const scanned = sites.find((site) => site['@name'] === target);
  if (!scanned) fail(`the report has no results for ${target}; the scan did not reach the app`);
  return sites.flatMap((site) => asArray(site.alerts, 'site alerts').map(toAlert));
}

function readAccepted(path: string): AcceptedAlert[] {
  return asArray(readJson(path), 'accepted alerts').map((raw) => {
    if (!isRecord(raw)) fail('each accepted alert must be an object');
    return {
      pluginId: asText(raw.pluginId, 'accepted pluginId'),
      reason: asText(raw.reason, `reason for accepted alert ${String(raw.pluginId)}`),
    };
  });
}

function describe(alert: Alert): string {
  return `[${RISK_NAMES[alert.risk] ?? '?'}] ${alert.name} (plugin ${alert.pluginId}) at ${alert.firstUri}`;
}

function main([reportPath, acceptedPath, target]: string[]): boolean {
  if (!reportPath || !acceptedPath || !target) {
    fail('usage: check-dast-report.ts <zap-report.json> <accepted-alerts.json> <target-url>');
  }
  const alerts = readAlerts(reportPath, target);
  const accepted = new Map(readAccepted(acceptedPath).map((entry) => [entry.pluginId, entry]));

  console.log('ZAP alerts by risk:');
  RISK_NAMES.forEach((name, risk) => {
    console.log(`  ${name}: ${String(alerts.filter((alert) => alert.risk === risk).length)}`);
  });

  const atRisk = alerts.filter((alert) => alert.risk >= BLOCKING_RISK);
  for (const alert of atRisk.filter((candidate) => accepted.has(candidate.pluginId))) {
    console.log(`Accepted: ${describe(alert)}: ${accepted.get(alert.pluginId)?.reason ?? ''}`);
  }
  const blocking = atRisk.filter((alert) => !accepted.has(alert.pluginId));
  for (const alert of blocking) console.error(`Blocking: ${describe(alert)}`);
  return blocking.length === 0;
}

try {
  process.exitCode = main(process.argv.slice(2)) ? 0 : 1;
} catch (error) {
  console.error(`check-dast-report: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
