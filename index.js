import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import pg from 'pg';

const { PORT = 5000, DATABASE_URL, PYTHON_AI_URL = 'http://localhost:8000' } = process.env;
const pool = new pg.Pool({ connectionString: DATABASE_URL });
const app = express();
app.use(cors());

const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 4 },
  fileFilter: (_req, f, cb) => OK_TYPES.includes(f.mimetype) ? cb(null, true) : cb(new Error('Only JPEG, PNG or WebP images are allowed')),
});
const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(s);
const toDto = (r) => ({ id: r.id, title: r.title, askingPrice: Number(r.asking_price), currency: r.currency,
  description: r.description, images: r.images, analysis: r.analysis, createdAt: r.created_at });

app.post('/api/inspections', upload.array('images', 4), async (req, res, next) => {
  try {
    const { title = '', askingPrice, currency = '₹', description = '' } = req.body;
    const price = Number(askingPrice);
    const files = req.files || [];
    if (!title.trim()) return res.status(400).json({ error: 'Title is required' });
    if (!Number.isFinite(price) || price <= 0) return res.status(400).json({ error: 'Asking price must be a positive number' });
    if (!['₹', '$', '€'].includes(currency)) return res.status(400).json({ error: 'Currency must be ₹, $ or €' });
    if (!description.trim()) return res.status(400).json({ error: 'Seller description is required' });
    if (files.length < 1) return res.status(400).json({ error: 'Upload 1 to 4 photos' });

    const fd = new FormData();
    files.forEach((f) => fd.append('images', new Blob([f.buffer], { type: f.mimetype }), f.originalname));
    fd.append('title', title); fd.append('asking_price', String(price));
    fd.append('currency', currency); fd.append('description', description);

    let ai;
    try {
      ai = await fetch(`${PYTHON_AI_URL}/analyze`, { method: 'POST', body: fd, signal: AbortSignal.timeout(300_000) });
    } catch (e) {
      const timeout = e.name === 'TimeoutError';
      return res.status(timeout ? 504 : 502).json({ error: timeout ? 'The AI service took too long to respond' : 'The AI service is not reachable' });
    }
    if (!ai.ok) {
      const body = await ai.json().catch(() => ({}));
      return res.status(502).json({ error: `AI service error: ${body.detail || ai.status}` });
    }
    const analysis = await ai.json();
    const images = files.map((f) => `data:${f.mimetype};base64,${f.buffer.toString('base64')}`);
    const { rows } = await pool.query(
      `INSERT INTO inspections (title, asking_price, currency, description, images, analysis)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [title.trim(), price, currency, description.trim(), JSON.stringify(images), JSON.stringify(analysis)]);
    res.status(201).json(toDto(rows[0]));
  } catch (e) { next(e); }
});

app.get('/api/inspections', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, asking_price, currency, created_at, images->0 AS thumb,
              jsonb_array_length(analysis->'findings') AS findings
       FROM inspections ORDER BY created_at DESC LIMIT 30`);
    res.json(rows.map((r) => ({ id: r.id, title: r.title, askingPrice: Number(r.asking_price), currency: r.currency,
      createdAt: r.created_at, thumb: r.thumb, findings: r.findings })));
  } catch (e) { next(e); }
});

app.get('/api/inspections/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const { rows } = await pool.query('SELECT * FROM inspections WHERE id=$1', [req.params.id]);
    rows[0] ? res.json(toDto(rows[0])) : res.status(404).json({ error: 'Inspection not found' });
  } catch (e) { next(e); }
});

app.delete('/api/inspections/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const r = await pool.query('DELETE FROM inspections WHERE id=$1', [req.params.id]);
    r.rowCount ? res.status(204).end() : res.status(404).json({ error: 'Inspection not found' });
  } catch (e) { next(e); }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Each photo must be 5 MB or smaller' : err.message });
  if (err.message?.startsWith('Only JPEG')) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

app.listen(PORT, () => console.log(`Node server on :${PORT} -> AI at ${PYTHON_AI_URL}`));
