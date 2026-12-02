import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import express from 'express';
import { createServer } from 'vite';
import { isDate, prepare } from './data';
import { dashboard } from './metrics';

const dataset = prepare(JSON.parse(readFileSync(new URL('../data/service-usage.json', import.meta.url), 'utf8')));
const app = express();
app.get('/api/dashboard', (req, res) => {
  const { service, from = dataset.bounds.from, to = dataset.bounds.to } = req.query;
  if (service !== undefined && (typeof service !== 'string' || !dataset.services.includes(service))) {
    return res.status(400).json({ error: 'Choose a known service.' });
  }
  if (!isDate(from) || !isDate(to) || from > to) {
    return res.status(400).json({ error: 'Provide an ordered date range in YYYY-MM-DD format.' });
  }
  return res.json(dashboard(dataset, { service: service ?? null, from, to }));
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown API route.' }));

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' });
app.use(vite.middlewares);
const { values } = parseArgs({
  options: { port: { type: 'string' }, host: { type: 'string' }, strictPort: { type: 'boolean' } },
});
const port = Number(values.port ?? process.env.PORT ?? 3000);
app.listen(port, values.host ?? '0.0.0.0', () => console.log(`SafeAI Operations at http://localhost:${port}`));
