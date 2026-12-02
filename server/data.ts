import type { Issue } from '../shared/types';

export type Observation = {
  date: string; service: string; region: string;
  requests: number | null; errors: number | null; latency: number | null; costCents: number | null;
};

const dayMs = 86_400_000;
export function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}
export function dates(from: string, to: string) {
  const count = Math.max(0, (Date.parse(to) - Date.parse(from)) / dayMs + 1);
  return Array.from({ length: count }, (_, i) => shift(from, i));
}
function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function nonnegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
const key = (date: string, service: string, region: string) => JSON.stringify([date, service, region]);

export function prepare(input: unknown) {
  if (!Array.isArray(input) || !input.length) throw new Error('Expected a nonempty usage snapshot.');
  type Group = {
    identity: Pick<Observation, 'date' | 'service' | 'region'>;
    rows: { index: number; values: unknown[] }[];
  };
  const groups = new Map<string, Group>();
  const pairs = new Map<string, {service: string; region: string}>();
  const issues: Issue[] = [];
  input.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !isDate(raw.date) ||
        typeof raw.service !== 'string' || !raw.service.trim() ||
        typeof raw.region !== 'string' || !raw.region.trim()) {
      throw new Error(`Invalid identity in source row ${i + 1}.`);
    }
    const identity = { date: raw.date, service: raw.service.trim().toLowerCase(), region: raw.region };
    const id = key(identity.date, identity.service, identity.region);
    pairs.set(key('', identity.service, identity.region), { service: identity.service, region: identity.region });
    const group: Group = groups.get(id) ?? { identity, rows: [] };
    group.rows.push({ index: i + 1, values: [raw.requests, raw.errors, raw.p95_ms, raw.cost_usd] });
    groups.set(id, group);
    if (raw.service !== identity.service) issues.push({
      ...identity, kind: 'normalized-name', rows: [i + 1],
      detail: `Source name “${raw.service}” maps to “${identity.service}” for identity checks.`,
    });
  });

  const observations: Observation[] = [];
  for (const { identity, rows } of groups.values()) {
    const report = (kind: Issue['kind'], detail: string) => issues.push({
      ...identity, kind, detail, rows: rows.map(row => row.index),
    });
    const [first, ...rest] = rows;
    if (rest.some(row => row.values.some((value, i) => !Object.is(value, first.values[i])))) {
      report('conflict', 'Conflicting values for this service-day. All source rows for the key were excluded.');
      continue;
    }
    if (rest.length) report('duplicate', 'Identical measurements for this service-day were counted once.');
    const [requests, errors, p95, cost] = first.values;
    const validCounts = count(requests) && count(errors) && errors <= requests;
    const latency = nonnegative(p95) ? p95 : null;
    const costCents = nonnegative(cost) && Number.isSafeInteger(Math.round(cost * 100)) ? Math.round(cost * 100) : null;
    if (!validCounts) report('invalid-reliability', 'Invalid request or error counts. Reliability is unavailable for this record.');
    if (latency === null) report(p95 == null ? 'missing-latency' : 'invalid-latency', 'Daily p95 is unavailable for this record.');
    if (costCents === null || !count(requests)) report('invalid-cost', 'Invalid cost or request count. This record was excluded from paired cost and request totals.');
    observations.push({
      ...identity, requests: count(requests) ? requests : null, errors: validCounts ? errors : null,
      latency, costCents,
    });
  }

  const sortedDates = [...groups.values()].map(group => group.identity.date).sort();
  const bounds = { from: sortedDates[0], to: sortedDates[sortedDates.length - 1] };
  for (const date of dates(bounds.from, bounds.to)) {
    for (const pair of pairs.values()) {
      if (!groups.has(key(date, pair.service, pair.region))) issues.push({
        date, ...pair, kind: 'missing-day', rows: [], detail: 'The snapshot has no source row for this service-day.',
      });
    }
  }
  return {
    observations, pairs: [...pairs.values()], bounds,
    services: [...new Set([...pairs.values()].map(pair => pair.service))].sort(),
    issues: issues.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service)),
  };
}
export type Dataset = ReturnType<typeof prepare>;
