import { describe, expect, it } from 'vitest';

import { evaluate, parseAccepted, parseAlerts, ReportError } from './report-gate';

const TARGET = 'http://web:8080';
const TODAY = '2026-12-10';

function zapAlert(pluginid: string, riskcode: string) {
  return { pluginid, alert: `alert ${pluginid}`, riskcode, instances: [{ uri: `${TARGET}/` }] };
}

function report(...alerts: object[]) {
  return { site: [{ '@name': TARGET, alerts }] };
}

function acceptance(pluginId: string, expires = '2027-03-01') {
  return { pluginId, reason: 'tracked in the backlog', expires };
}

function gate(alerts: object[], accepted: object[] = []) {
  return evaluate(parseAlerts(report(...alerts), TARGET), parseAccepted(accepted), TODAY);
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
    expect(() => parseAccepted([{ ...acceptance('10038'), reason: ' ' }])).toThrow(
      'reason for accepted alert 10038',
    );
  });

  it.each([undefined, '2027-02-30', '2027-13-01', '01/03/2027'])(
    'rejects expires=%s',
    (expires) => {
      expect(() => parseAccepted([{ ...acceptance('10038'), expires }])).toThrow(
        'expires for accepted alert 10038 must be a YYYY-MM-DD date',
      );
    },
  );
});

describe('evaluate', () => {
  it('never blocks Informational or Low alerts', () => {
    const result = gate([zapAlert('10027', '0'), zapAlert('90004', '1')]);
    expect(result.blocking).toEqual([]);
    expect(result.riskCounts.map(({ count }) => count)).toEqual([1, 1, 0, 0]);
  });

  it('blocks a Medium alert that is not accepted', () => {
    const [blocked] = gate([zapAlert('10038', '2')]).blocking;
    expect(blocked?.alert.pluginId).toBe('10038');
    expect(blocked?.expiredAcceptance).toBeUndefined();
  });

  it('lets an accepted Medium alert through', () => {
    const result = gate([zapAlert('10038', '2')], [acceptance('10038')]);
    expect(result.blocking).toEqual([]);
    expect(result.accepted).toMatchObject([{ alert: { pluginId: '10038' } }]);
  });

  it('accepts through the day before expires and blocks on the expires day, like .snyk', () => {
    const medium = [zapAlert('10038', '2')];
    expect(gate(medium, [acceptance('10038', '2026-12-11')]).blocking).toEqual([]);
    expect(gate(medium, [acceptance('10038', TODAY)]).blocking).toMatchObject([
      { alert: { pluginId: '10038' }, expiredAcceptance: { expires: TODAY } },
    ]);
  });
});
