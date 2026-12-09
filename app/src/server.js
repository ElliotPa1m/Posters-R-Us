import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAllProducts } from './shopify.js';
import { planBatch, runBatch } from './batch.js';
import { listLogs, getLog } from './db.js';
import { basicAuth } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');

const app = express();
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.use(basicAuth);

app.get('/', (req, res) => res.sendFile(path.join(publicDir, 'index.html')));
app.get('/logs', (req, res) => res.sendFile(path.join(publicDir, 'logs.html')));
app.use(express.static(publicDir));

app.get('/api/products', async (req, res) => {
  const products = await fetchAllProducts();
  res.json({ count: products.length, products });
});

app.post('/api/batch/preview', async (req, res) => {
  res.json(await planBatch(req.body));
});

app.post('/api/batch/run', async (req, res) => {
  res.json(await runBatch(req.body));
});

app.get('/api/logs', async (req, res) => {
  res.json(await listLogs());
});

app.get('/api/logs/:id', async (req, res) => {
  const log = await getLog(req.params.id);
  if (!log) return res.status(404).json({ error: 'Loggen finns inte' });
  res.json(log);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Posters Batch Manager kör på http://localhost:${port}`);
});

export default app;
