export type Metric = 'errorRate' | 'latency' | 'unitCost';
export type Coverage = { expected: number; reliability: number; latency: number; cost: number };
export type Issue = {
  kind: 'duplicate' | 'conflict' | 'missing-day' | 'missing-latency' | 'invalid-cost' | 'invalid-reliability' | 'invalid-latency' | 'normalized-name';
  date: string;
  service: string;
  region: string;
  rows: number[];
  detail: string;
};
export type Change = { previous: number; recent: number; delta: number; previousDays: number; recentDays: number };
export type Summary = {
  service: string;
  region: string;
  errorRate: number | null;
  errors: number | null;
  requests: number | null;
  unitCost: number | null;
  spend: number | null;
  latency: Change | null;
  coverage: Coverage;
};
export type Dashboard = {
  services: string[];
  bounds: { from: string; to: string };
  selection: { service: string | null; from: string; to: string };
  totals: Omit<Summary, 'service' | 'region' | 'latency'>;
  latencyStatus: 'increase' | 'no-increase' | 'unavailable';
  latencyLeader: { service: string; change: Change } | null;
  latencySeriesService: string | null;
  comparison: { previous: { from: string; to: string }; recent: { from: string; to: string } } | null;
  summaries: Summary[];
  daily: { date: string; errorRate: number | null; unitCost: number | null; latency: number | null; coverage: Coverage }[];
  issues: Issue[];
  insights: { service: string; errorDelta: number; latencyPercent: number }[];
};
