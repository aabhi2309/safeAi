# SafeAI Service Operations Dashboard

Review where requests are failing, which services are slowing down, and how much it costs to serve traffic. The bundled usage snapshot covers October 1–30, 2026 and eight services.

## Run locally

From this directory, use Node 22.12+ (or Node 20.19+) and npm.

```sh
npm ci && npm run dev
```

Open http://localhost:3000. Express serves the API and Vite serves the UI in the same process. On subsequent runs, use `npm run dev`. Set `PORT` to use another port. The app reads the bundled snapshot at startup.

```sh
npm test
npm run build
```

The build checks TypeScript and bundles the frontend. The launch command above serves both the UI and API for local review.

## API

`GET /api/dashboard` defaults to all services and the full snapshot. Query parameters are optional. For example, `/api/dashboard?service=search&from=2026-10-17&to=2026-10-30` selects Search over an inclusive date range. Unknown services, invalid calendar dates, and reversed ranges return HTTP 400. Ranges without observations return HTTP 200 with an empty series and null metrics.

The response contains service options, snapshot and selection bounds, overall totals, a latency comparison, service summaries, a daily series, data-quality notices, and any deterioration insights. Coverage counts are scoped to the snapshot days in the selection.

## Data decisions

The raw [SafeAI usage snapshot](https://hiring.safeai.global/datasets/service-usage.json) is retained in `data/service-usage.json`. Each source row represents a date, service, and region. There is one region per service in this snapshot.

- Normalize service names by trimming whitespace and lowercasing for identity checks. Count the exact October 12 Payments duplicate once.
- Exclude both conflicting October 19 Payments rows. Leave the missing October 19 Web Gateway row unresolved. The disputed row's attribution needs source confirmation.
- Keep the other measurements on rows with missing p95 or invalid cost. Treat the negative Search cost as unavailable pending billing clarification.
- Compute error rate from paired error and request totals. Compute unit cost from paired cost and request totals. Return null when the eligible denominator is zero.
- Compare medians of daily p95 over two consecutive seven-day periods ending at the selected end date. Require at least six latency samples per week. Raw request-duration samples or compatible histograms would be needed to calculate a period-wide request p95.
- Flag deterioration when the same service's error rate rises by at least 0.5 percentage points and its median daily p95 rises by at least 25%. Require at least six valid days for each metric per week and a positive latency baseline. These thresholds are investigation heuristics.
