import { describe, expect, it } from 'vitest';

import { evaluate, parseAccepted, parseAlerts, ReportError } from './report-gate';

const TARGET = 'http://web:8080';

function zapAlert(pluginid: string, riskcode: string) {
  return { pluginid, alert: `alert ${pluginid}`, riskcode, instances: [{ uri: `${TARGET}/` }] };
}

function report(...alerts: object[]) {
  return { site: [{ '@name': TARGET, alerts }] };
}

function gate(alerts: object[], accepted: object[] = []) {
  return evaluate(parseAlerts(report(...alerts), TARGET), parseAccepted(accepted));
}

describe('parseAlerts', () => {
  it('fails when the report has no results for the target', () => {
    expect(() => parseAlerts(report(), 'http://other:8080')).toThrow(ReportError);
  });

  it('fails on an unknown riskcode', () => {
    expect(() => parseAlerts(report(zapAlert('1', '4')), TARGET)).toThrow('unknown ZAP riskcode 4');
  });
});

describe('parseAccepted', () => {
  it('requires a reason', () => {
    expect(() => parseAccepted([{ pluginId: '10038', reason: ' ' }])).toThrow(
      'reason for accepted alert 10038',
    );
  });
});

describe('evaluate', () => {
  it('never blocks Informational or Low alerts', () => {
    const result = gate([zapAlert('10027', '0'), zapAlert('90004', '1')]);
    expect(result.blocking).toEqual([]);
    expect(result.riskCounts.map(({ count }) => count)).toEqual([1, 1, 0, 0]);
  });

  it('blocks a Medium alert that is not accepted', () => {
    expect(gate([zapAlert('10038', '2')]).blocking).toMatchObject([{ pluginId: '10038' }]);
  });

  it('lets an accepted Medium alert through', () => {
    const result = gate([zapAlert('10038', '2')], [{ pluginId: '10038', reason: 'tracked' }]);
    expect(result.blocking).toEqual([]);
    expect(result.accepted).toMatchObject([{ alert: { pluginId: '10038' } }]);
  });
});
