import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Change, Dashboard, Metric } from '../shared/types';
import './styles.css';

const number = new Intl.NumberFormat('en-US');
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const metricNames = { errorRate: 'Error rate', latency: 'Daily p95', unitCost: 'Unit cost' };
const coverageKey = { errorRate: 'reliability', latency: 'latency', unitCost: 'cost' } as const;
const display = (value: number | null, render: (value: number) => string) => value === null ? '—' : render(value);
const percent = (value: number) => `${value.toFixed(3)}%`;
const unit = (value: number) => `$${value.toFixed(3)}`;
const delta = (value: number) => `${value > 0 ? '+' : ''}${number.format(value)} ms`;
const shortDate = (value: string) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const formatMetric = { errorRate: percent, latency: (value: number) => `${number.format(value)} ms`, unitCost: unit };
const issueNames = {
  'duplicate': 'Duplicate', 'conflict': 'Conflicting records', 'missing-day': 'Missing service-day',
  'missing-latency': 'Missing latency', 'invalid-cost': 'Invalid cost', 'invalid-reliability': 'Invalid counts',
  'invalid-latency': 'Invalid latency', 'normalized-name': 'Name normalization',
};

function latencyDetail(change: Change) {
  return `${number.format(change.previous)} → ${number.format(change.recent)} ms · ${change.previousDays}/7 and ${change.recentDays}/7 days`;
}

function Trend({ data, metric, setMetric }: { data: Dashboard; metric: Metric; setMetric: (metric: Metric) => void }) {
  const colors = { errorRate: '#f7a278', latency: '#a5e4ce', unitCost: '#aeb8ff' };
  const hasValues = data.daily.some(day => day[metric] !== null);
  return <section className="panel trend" aria-labelledby="trend-title">
    <div className="panel-header">
      <div><h2 id="trend-title">{metricNames[metric]} trend</h2>
        <p>{(metric === 'latency' ? data.latencySeriesService : data.selection.service) ?? (metric === 'latency' ? 'No latency series' : 'All services')}
          {metric === 'unitCost' ? ' · USD per 1,000 requests' : metric === 'latency' ? ' · milliseconds' : ' · % of observed requests'}</p></div>
      <div className="metric-switch" aria-label="Trend metric">
        {(Object.keys(metricNames) as Metric[]).map(key =>
          <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>{metricNames[key]}</button>)}
      </div>
    </div>
    {hasValues ? <>
      <div className="chart" role="img" aria-label={`${metricNames[metric]} by day. Daily values are available under Trend data.`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.daily} margin={{ top: 12, right: 16, left: 4, bottom: 3 }}>
            <CartesianGrid stroke="#263734" vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={24} tick={{ fill: '#a2b6b1', fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis width={64} tickFormatter={formatMetric[metric]} tick={{ fill: '#a2b6b1', fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip content={({ active, label }) => {
              const day = data.daily.find(row => row.date === label);
              if (!active || !day) return null;
              const coverage = day.coverage;
              return <div className="tooltip"><strong>{shortDate(day.date)}</strong><div>{display(day[metric], formatMetric[metric])}</div>
                {metric !== 'latency' && <small>{coverage[coverageKey[metric]]}/{coverage.expected} service-days</small>}</div>;
            }} />
            <Line key={metric} type="linear" dataKey={metric} stroke={colors[metric]} strokeWidth={2.5}
              dot={data.daily.length <= 3} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {metric !== 'latency' && data.daily.some(day => day.coverage[coverageKey[metric]] < day.coverage.expected) &&
        <p className="chart-note">Some days use partial data. Hover or open the daily values for coverage.</p>}
      <details className="trend-data"><summary>Trend data</summary>
        <div className="scroll"><table><thead><tr><th scope="col">Date</th><th scope="col">{metricNames[metric]}</th>
          {metric !== 'latency' && <th scope="col">Coverage</th>}</tr></thead><tbody>
          {data.daily.map(day => <tr key={day.date}><td>{day.date}</td><td>{display(day[metric], formatMetric[metric])}</td>
            {metric !== 'latency' && <td>{day.coverage[coverageKey[metric]]}/{day.coverage.expected}</td>}</tr>)}
        </tbody></table></div>
      </details>
    </> : <p className="empty">No observations for this metric in the selected range.</p>}
  </section>;
}

function App() {
  const [data, setData] = useState<Dashboard>();
  const [service, setService] = useState('');
  const [range, setRange] = useState<{ from: string; to: string }>();
  const [metric, setMetric] = useState<Metric>('errorRate');
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dateError, setDateError] = useState('');
  function selectService(value: string) {
    if (value === service) return;
    setService(value);
    setLoading(true);
  }

  useEffect(() => {
    const request = new AbortController();
    const params = new URLSearchParams(range);
    if (service) params.set('service', service);
    fetch(`/api/dashboard?${params}`, { signal: request.signal })
      .then(async response => {
        if (!response.ok) throw new Error('The dashboard could not load. Check the filters or try again.');
        const result: Dashboard = await response.json();
        if (!request.signal.aborted) {
          setData(result);
          setError('');
        }
      })
      .catch((reason: unknown) => {
        if (!request.signal.aborted) setError(reason instanceof Error ? reason.message : 'The dashboard could not load.');
      })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [service, range, retry]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const from = String(fields.get('from'));
    const to = String(fields.get('to'));
    if (from > to) {
      setDateError('The start date must be on or before the end date.');
      return;
    }
    setDateError('');
    setLoading(true);
    setRange({ from, to });
  }

  const leader = data?.latencyLeader;
  const latestRange = data?.selection;
  const coverage = data?.totals.coverage;
  const hasResults = coverage && (coverage.reliability > 0 || coverage.latency > 0 || coverage.cost > 0);
  return <>
    <header className="topbar"><div className="topbar-inner">
      <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>SafeAI</div>
      <span className="top-label">Operations dashboard</span>
    </div></header>
    <main>
      <div className="page-heading">
        <div><h1>Service operations</h1>
          <p>{latestRange ? `${shortDate(latestRange.from)} – ${shortDate(latestRange.to)}, ${latestRange.to.slice(0, 4)}` : 'Usage snapshot'}
            {data ? ` · ${data.services.length} services in snapshot` : ''}</p></div>
        {data && <label className="service-filter">Service<select value={service} onChange={event => selectService(event.target.value)}>
          <option value="">All services</option>{data.services.map(name => <option key={name}>{name}</option>)}
        </select></label>}
      </div>
      {data && <form className="date-form" key={`${latestRange?.from}/${latestRange?.to}`} onSubmit={applyRange}>
        <label>From<input type="date" name="from" required defaultValue={latestRange?.from} min={data.bounds.from} max={data.bounds.to} /></label>
        <label>Through<input type="date" name="to" required defaultValue={latestRange?.to} min={data.bounds.from} max={data.bounds.to} /></label>
        <button type="submit">Apply dates</button>
        {dateError && <p className="attention" role="alert">{dateError}</p>}
      </form>}
      {loading && <p className="state" role="status">Loading dashboard…</p>}
      {!loading && error && <div className="state" role="alert">{error} <button onClick={() => { setLoading(true); setRetry(retry + 1); }}>Retry</button></div>}
      {!loading && !error && data && !hasResults && <p className="state">No usable observations match this selection.</p>}
      {!loading && !error && data && <>
        <div className="kpis">
          <article className="kpi">
            <h2>Request error rate</h2><strong>{display(data.totals.errorRate, percent)}</strong>
            <p>{display(data.totals.errors, number.format)} errors / {display(data.totals.requests, number.format)} requests</p>
          </article>
          <article className="kpi">
            <h2>Largest recent p95 increase</h2><strong className={leader ? 'attention' : ''}>
              {leader ? delta(leader.change.delta) : data.latencyStatus === 'no-increase' ? 'No increase' : 'Unavailable'}
            </strong>
            <p>{leader ? `${leader.service} · ${latencyDetail(leader.change)}` :
              data.latencyStatus === 'no-increase' ? 'Median daily p95 was flat or improved in eligible services.' :
              data.comparison ? 'Requires at least 6 latency samples in each week.' : 'Requires a date range of at least 14 days.'}</p>
          </article>
          <article className="kpi">
            <h2>Cost per 1,000 requests</h2><strong>{display(data.totals.unitCost, unit)}</strong>
            <p>{display(data.totals.spend, value => `${money.format(value)} observed spend`)}</p>
          </article>
        </div>
        {data.insights.length > 0 && <aside className="insight" aria-label="Deteriorating services">
          {data.insights.map(item => <div key={item.service}><strong>Investigate {item.service}</strong>
            <p>Error rate rose {item.errorDelta.toFixed(2)} percentage points and median daily p95 rose {item.latencyPercent.toFixed(0)}% across consecutive weeks.
              Check recent deploys and upstream dependencies.</p></div>)}
        </aside>}
        <Trend data={data} metric={metric} setMetric={setMetric} />
        <section className="panel" aria-labelledby="services-title">
          <div className="panel-header"><div><h2 id="services-title">Service breakdown</h2><p>Ranked by observed errors
            {data.comparison && ` · p95 change compares ${shortDate(data.comparison.previous.from)}–${shortDate(data.comparison.previous.to)} with ${shortDate(data.comparison.recent.from)}–${shortDate(data.comparison.recent.to)}`}</p></div></div>
          <div className="scroll"><table><thead><tr>
            <th scope="col">Service</th><th scope="col">Errors</th><th scope="col">Error rate</th>
            <th scope="col">p95 change</th><th scope="col">Cost / 1k</th><th scope="col">Spend</th><th scope="col">Service-days</th>
          </tr></thead><tbody>{data.summaries.map(row => <tr key={`${row.service}/${row.region}`}>
            <th scope="row"><button className="service-link" onClick={() => selectService(row.service)}>{row.service}</button><small>{row.region}</small></th>
            <td>{display(row.errors, number.format)}</td><td>{display(row.errorRate, percent)}</td>
            <td>{row.latency ? <><span className={row.latency.delta > 0 ? 'attention' : ''}>{delta(row.latency.delta)}</span>
              <small>{latencyDetail(row.latency)}</small></> : '—'}</td>
            <td>{display(row.unitCost, unit)}</td><td>{display(row.spend, money.format)}</td>
            <td>{row.coverage.reliability}/{row.coverage.expected}</td>
          </tr>)}</tbody></table></div>
        </section>
        <section className="panel quality" aria-labelledby="quality-title">
          <div className="panel-header"><div><h2 id="quality-title">Data quality</h2><p>Eligible service-days by metric</p></div></div>
          <div className="coverage">{(['reliability', 'latency', 'cost'] as const).map(key => <span key={key}>
            {key} <strong>{data.totals.coverage[key]}/{data.totals.coverage.expected}</strong>
          </span>)}</div>
          {data.issues.length > 0 ? <details><summary>{data.issues.length} quality notices</summary>
            <ul>{data.issues.map(issue => <li key={`${issue.date}/${issue.service}/${issue.region}/${issue.kind}`}>
              <strong>{issueNames[issue.kind]} · {shortDate(issue.date)} · {issue.service}</strong>
              <p>{issue.detail}{issue.rows.length > 0 && ` Source rows: ${issue.rows.join(', ')}.`}</p>
            </li>)}</ul></details> : <p>No quality notices for this selection.</p>}
        </section>
      </>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
