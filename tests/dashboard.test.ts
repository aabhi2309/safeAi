import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isDate, prepare } from '../server/data';
import { aggregate, dashboard } from '../server/metrics';

const dataset = prepare(JSON.parse(readFileSync(new URL('../data/service-usage.json', import.meta.url), 'utf8')));
const all = dashboard(dataset, { service: null, ...dataset.bounds });

describe('snapshot cleaning', () => {
  it('deduplicates exact measurements and quarantines ambiguous identities', () => {
    expect(dataset.services).toHaveLength(8);
    expect(dataset.observations).toHaveLength(238);
    expect(dataset.observations.filter(row => row.service === 'payments-api' && row.date === '2026-10-12')).toHaveLength(1);
    expect(dataset.observations.filter(row => ['payments-api', 'web-gateway'].includes(row.service) && row.date === '2026-10-19')).toEqual([]);
    expect(dataset.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'conflict', service: 'payments-api', date: '2026-10-19' }),
      expect.objectContaining({ kind: 'missing-day', service: 'web-gateway', date: '2026-10-19', rows: [] }),
    ]));
  });

  it('keeps unrelated metrics when cost or latency is unavailable', () => {
    expect(dataset.observations.find(row => row.service === 'search' && row.date === '2026-10-09')).toMatchObject({
      requests: 273809, errors: 1695, latency: 248, costCents: null,
    });
    expect(dataset.observations.find(row => row.service === 'auth-api' && row.date === '2026-10-15')).toMatchObject({
      requests: 179434, errors: 425, latency: null, costCents: 4226,
    });
    expect(all.totals.coverage).toEqual({ expected: 240, reliability: 238, latency: 236, cost: 237 });
  });
});

describe('dashboard metrics', () => {
  it('reproduces the audited totals and identifies the late-month regression', () => {
    expect(all.totals).toMatchObject({ requests: 44133921, errors: 167073, spend: 16616.27 });
    expect(all.totals.errorRate).toBeCloseTo(0.378559, 6);
    expect(all.totals.unitCost).toBeCloseTo(0.378847, 6);
    expect(all.latencyLeader).toMatchObject({ service: 'search', change: { previous: 264, recent: 1102, delta: 838 } });
    expect(all.insights.map(insight => insight.service)).toEqual(['search']);
  });

  it('uses paired denominators and returns null when request volume is zero', () => {
    const base = { date: '2026-10-01', service: 'a', region: 'r', latency: null };
    const first = { ...base, requests: 10, errors: 5, costCents: 100 };
    const second = { ...base, requests: 90, errors: 0, costCents: null };
    expect(aggregate([first, second], 2)).toMatchObject({ errorRate: 5, unitCost: 100 });
    expect(aggregate([{ ...first, requests: 0, errors: 0 }], 1)).toMatchObject({ errorRate: null, unitCost: null, spend: 1 });
  });

  it('filters inclusively and keeps a gap for a missing day', () => {
    const result = dashboard(dataset, { service: 'web-gateway', from: '2026-10-18', to: '2026-10-20' });
    expect(result.summaries.map(row => row.service)).toEqual(['web-gateway']);
    expect(result.daily.map(day => day.date)).toEqual(['2026-10-18', '2026-10-19', '2026-10-20']);
    expect(result.daily[1]).toMatchObject({ errorRate: null, unitCost: null, latency: null });
    expect(result.totals.coverage).toEqual({ expected: 3, reliability: 2, latency: 2, cost: 2 });
    expect(result.latencyStatus).toBe('unavailable');
    expect(result.issues).toHaveLength(1);
  });

  it('enforces calendar windows and minimum sample counts', () => {
    expect(all.comparison).toEqual({
      previous: { from: '2026-10-17', to: '2026-10-23' }, recent: { from: '2026-10-24', to: '2026-10-30' },
    });
    expect(all.summaries.find(row => row.service === 'web-gateway')?.latency).toMatchObject({ previousDays: 6, recentDays: 7 });
    const result = dashboard(dataset, { service: 'search', from: '2026-10-17', to: '2026-11-01' });
    expect(result.latencyStatus).toBe('unavailable');
    expect(result.insights).toEqual([]);
  });

  it('returns an empty series outside the snapshot and rejects invalid calendar dates', () => {
    const result = dashboard(dataset, { service: null, from: '2026-11-01', to: '2026-11-30' });
    expect(result.daily).toEqual([]);
    expect(result.totals).toMatchObject({ errorRate: null, unitCost: null, coverage: { expected: 0 } });
    expect(result.latencyStatus).toBe('unavailable');
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('2026-2-01')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
  });
});
