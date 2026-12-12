export const RISK_NAMES = ['Informational', 'Low', 'Medium', 'High'] as const;
const BLOCKING_RISK = 2;

export interface Alert {
  readonly pluginId: string;
  readonly name: string;
  readonly risk: number;
  readonly firstUri: string;
}

export interface AcceptedAlert {
  readonly pluginId: string;
  readonly reason: string;
  readonly expires: string;
}

export interface BlockingAlert {
  readonly alert: Alert;
  readonly expiredAcceptance?: AcceptedAlert;
}

export interface GateResult {
  readonly riskCounts: readonly { readonly risk: string; readonly count: number }[];
  readonly accepted: readonly { alert: Alert; acceptance: AcceptedAlert }[];
  readonly blocking: readonly BlockingAlert[];
}

export class ReportError extends Error {
  override readonly name = 'ReportError';
}

function fail(message: string): never {
  throw new ReportError(message);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown, what: string): unknown[] {
  return Array.isArray(value) ? value : fail(`${what} must be a list`);
}

function asText(value: unknown, what: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fail(`${what} must be a text`);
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

export function parseAlerts(report: unknown, target: string): Alert[] {
  if (!isRecord(report)) fail('ZAP report must be an object');
  const sites = asArray(report.site, 'report site').filter(isRecord);
  if (!sites.some((site) => site['@name'] === target)) {
    fail(`the report has no results for ${target}; the scan did not reach the app`);
  }
  return sites.flatMap((site) => asArray(site.alerts, 'site alerts').map(toAlert));
}

function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  // Date turns 2027-02-30 into March 2 without an error; the round trip catches it.
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

export function parseAccepted(raw: unknown): AcceptedAlert[] {
  return asArray(raw, 'accepted alerts').map((entry) => {
    if (!isRecord(entry)) fail('each accepted alert must be an object');
    return {
      pluginId: asText(entry.pluginId, 'accepted pluginId'),
      reason: asText(entry.reason, `reason for accepted alert ${String(entry.pluginId)}`),
      expires: isCalendarDate(String(entry.expires))
        ? String(entry.expires)
        : fail(`expires for accepted alert ${String(entry.pluginId)} must be a YYYY-MM-DD date`),
    };
  });
}

export function evaluate(
  alerts: readonly Alert[],
  accepted: readonly AcceptedAlert[],
  today: string,
): GateResult {
  const acceptanceById = new Map(accepted.map((entry) => [entry.pluginId, entry]));
  const acceptedAlerts: { alert: Alert; acceptance: AcceptedAlert }[] = [];
  const blocking: BlockingAlert[] = [];
  for (const alert of alerts.filter((candidate) => candidate.risk >= BLOCKING_RISK)) {
    const acceptance = acceptanceById.get(alert.pluginId);
    if (!acceptance) blocking.push({ alert });
    else if (today < acceptance.expires) acceptedAlerts.push({ alert, acceptance });
    else blocking.push({ alert, expiredAcceptance: acceptance });
  }
  return {
    riskCounts: RISK_NAMES.map((name, risk) => ({
      risk: name,
      count: alerts.filter((alert) => alert.risk === risk).length,
    })),
    accepted: acceptedAlerts,
    blocking,
  };
}
