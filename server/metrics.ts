import type { Change, Dashboard } from '../shared/types';
import { dates, shift, type Dataset, type Observation } from './data';

function ratio(numerator: number, denominator: number, multiplier: number) {
  return denominator > 0 ? multiplier * numerator / denominator : null;
}

export function aggregate(rows: Observation[], expected: number) {
  let requests = 0, errors = 0, costRequests = 0, cents = 0;
  const coverage = { expected, reliability: 0, latency: 0, cost: 0 };
  for (const row of rows) {
    if (row.requests !== null && row.errors !== null) {
      requests += row.requests;
      errors += row.errors;
      coverage.reliability++;
    }
    if (row.latency !== null) coverage.latency++;
    if (row.requests !== null && row.costCents !== null) {
      costRequests += row.requests;
      cents += row.costCents;
      coverage.cost++;
    }
  }
  return {
    requests: coverage.reliability ? requests : null,
    errors: coverage.reliability ? errors : null,
    spend: coverage.cost ? cents / 100 : null,
    errorRate: ratio(errors, requests, 100),
    unitCost: ratio(cents / 100, costRequests, 1000),
    coverage,
  };
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

export function compareLatency(previous: Observation[], recent: Observation[]): Change | null {
  const p = previous.flatMap(row => row.latency === null ? [] : [row.latency]);
  const r = recent.flatMap(row => row.latency === null ? [] : [row.latency]);
  if (p.length < 6 || r.length < 6) return null;
  const baseline = median(p);
  const latest = median(r);
  return { previous: baseline, recent: latest, delta: latest - baseline, previousDays: p.length, recentDays: r.length };
}

export function dashboard(dataset: Dataset, selection: Dashboard['selection']): Dashboard {
  const { service, from, to } = selection;
  const windowRows = (rows: Observation[], start: string, end: string) =>
    rows.filter(row => row.date >= start && row.date <= end);
  const pairs = dataset.pairs.filter(pair => !service || pair.service === service);
  const rows = windowRows(dataset.observations, from, to).filter(row => !service || row.service === service);
  // Intersect with the snapshot before enumerating dates, including for very large API ranges.
  const days = dates(from > dataset.bounds.from ? from : dataset.bounds.from, to < dataset.bounds.to ? to : dataset.bounds.to);
  const comparison = days.length && Date.parse(to) - Date.parse(from) >= 13 * 86_400_000
    ? { previous: { from: shift(to, -13), to: shift(to, -7) }, recent: { from: shift(to, -6), to } }
    : null;
  const insights: Dashboard['insights'] = [];
  const summaries = pairs.map(pair => {
    const own = rows.filter(row => row.service === pair.service && row.region === pair.region);
    const previous = comparison ? windowRows(own, comparison.previous.from, comparison.previous.to) : [];
    const recent = comparison ? windowRows(own, comparison.recent.from, comparison.recent.to) : [];
    const latency = compareLatency(previous, recent);
    if (latency && latency.previous > 0) {
      const p = aggregate(previous, 7);
      const r = aggregate(recent, 7);
      if (p.coverage.reliability >= 6 && r.coverage.reliability >= 6 && p.errorRate !== null && r.errorRate !== null) {
        const errorDelta = r.errorRate - p.errorRate;
        const latencyPercent = 100 * latency.delta / latency.previous;
        if (errorDelta >= 0.5 && latencyPercent >= 25) insights.push({ service: pair.service, errorDelta, latencyPercent });
      }
    }
    return { ...pair, ...aggregate(own, days.length), latency };
  }).sort((a, b) => (b.errors ?? -1) - (a.errors ?? -1) || a.service.localeCompare(b.service));

  const ranked = summaries.flatMap(summary => summary.latency ? [{ service: summary.service, region: summary.region, change: summary.latency }] : [])
    .sort((a, b) => b.change.delta - a.change.delta || a.service.localeCompare(b.service));
  const leader = ranked[0]?.change.delta > 0 ? ranked[0] : null;
  const latencyPair = leader ?? (service ? pairs[0] : ranked[0] ?? summaries[0]);
  const hasLatency = latencyPair && rows.some(row => row.service === latencyPair.service && row.region === latencyPair.region && row.latency !== null);

  return {
    services: dataset.services, bounds: dataset.bounds, selection, comparison,
    totals: aggregate(rows, pairs.length * days.length),
    latencyStatus: leader ? 'increase' : ranked.length ? 'no-increase' : 'unavailable',
    latencyLeader: leader,
    latencySeriesService: hasLatency ? latencyPair.service : null,
    summaries,
    daily: days.map(date => {
      const dayRows = rows.filter(row => row.date === date);
      const { errorRate, unitCost, coverage } = aggregate(dayRows, pairs.length);
      return { date, errorRate, unitCost, coverage,
        latency: dayRows.find(row => row.service === latencyPair?.service && row.region === latencyPair.region)?.latency ?? null,
      };
    }),
    issues: dataset.issues.filter(issue => issue.date >= from && issue.date <= to && (!service || issue.service === service)),
    insights: insights.sort((a, b) => b.errorDelta - a.errorDelta),
  };
}
